import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Midi } from '@tonejs/midi'
import Soundfont from 'soundfont-player'
import NoteStaff, { midiToStaffInfo } from './NoteStaff'
import NoteSheet from './NoteSheet'

export default function MidiPlayer({ midiUrl, originalUrl, onReset }) {
    const [isPlaying, setIsPlaying] = useState(false)
    const [isLoading, setIsLoading] = useState(true)
    const [tempo, setTempo] = useState(100) // percentage
    const [progress, setProgress] = useState(0)
    const [currentTime, setCurrentTime] = useState(0)
    const [duration, setDuration] = useState(0)
    const [error, setError] = useState(null)
    const [currentNote, setCurrentNote] = useState(null)
    const [activeNoteIndex, setActiveNoteIndex] = useState(-1)

    const audioCtxRef = useRef(null)
    const instrumentRef = useRef(null)
    const midiDataRef = useRef(null)
    const scheduledNotesRef = useRef([])
    const playStartRef = useRef(0)
    const pauseOffsetRef = useRef(0)
    const animFrameRef = useRef(null)
    const tempoRef = useRef(100)
    const currentNoteRef = useRef(null)
    const activeNoteIndexRef = useRef(-1)
    const isPlayingRef = useRef(false)

    // Keep tempo ref in sync
    useEffect(() => {
        tempoRef.current = tempo
    }, [tempo])

    // Load MIDI and instrument on mount
    useEffect(() => {
        let cancelled = false

        async function loadAll() {
            try {
                setIsLoading(true)
                setError(null)

                // Create AudioContext
                const ctx = new (window.AudioContext || window.webkitAudioContext)()
                audioCtxRef.current = ctx

                // Load flute instrument
                const flute = await Soundfont.instrument(ctx, 'flute', {
                    soundfont: 'MusyngKite',
                    gain: 2.5
                })
                if (cancelled) return
                instrumentRef.current = flute

                // Fetch and parse MIDI
                const response = await fetch(midiUrl)
                const arrayBuffer = await response.arrayBuffer()
                const midi = new Midi(arrayBuffer)

                if (cancelled) return
                midiDataRef.current = midi

                // Calculate total duration
                let maxTime = 0
                midi.tracks.forEach(track => {
                    track.notes.forEach(note => {
                        const end = note.time + note.duration
                        if (end > maxTime) maxTime = end
                    })
                })
                setDuration(maxTime)
                setIsLoading(false)

            } catch (err) {
                if (!cancelled) {
                    console.error('Failed to load MIDI:', err)
                    setError('Failed to load the MIDI file. Please try again.')
                    setIsLoading(false)
                }
            }
        }

        loadAll()

        return () => {
            cancelled = true
            stopPlayback()
        }
    }, [midiUrl])

    const allNotes = useMemo(() => {
        if (!midiDataRef.current) return []
        const notes = []
        midiDataRef.current.tracks.forEach(track => {
            track.notes.forEach(note => {
                notes.push(note)
            })
        })
        return notes.sort((a, b) => a.time - b.time)
    }, [duration]) // Recompute when midiData is loaded (duration is set then)

    const stopScheduledNotes = useCallback(() => {
        scheduledNotesRef.current.forEach(node => {
            try { node.stop() } catch (e) { /* ignore */ }
        })
        scheduledNotesRef.current = []
    }, [])

    const updateProgress = useCallback(() => {
        if (!isPlayingRef.current || !playStartRef.current || !duration) return

        const elapsed = audioCtxRef.current.currentTime - playStartRef.current + pauseOffsetRef.current
        const tempoAdjusted = elapsed * (tempoRef.current / 100)
        setCurrentTime(Math.min(tempoAdjusted, duration))
        setProgress(Math.min((tempoAdjusted / duration) * 100, 100))

        // Track the currently sounding note
        if (allNotes.length > 0) {
            let activeNote = null
            let aIndex = -1
            for (let i = 0; i < allNotes.length; i++) {
                const note = allNotes[i]
                if (note.time <= tempoAdjusted && note.time + note.duration > tempoAdjusted) {
                    activeNote = note.midi
                    aIndex = i
                }
            }
            if (activeNote !== currentNoteRef.current) {
                currentNoteRef.current = activeNote
                setCurrentNote(activeNote)
            }
            if (aIndex !== activeNoteIndexRef.current) {
                activeNoteIndexRef.current = aIndex
                setActiveNoteIndex(aIndex)
            }
        }

        if (tempoAdjusted >= duration) {
            setIsPlaying(false)
            setProgress(100)
            setCurrentTime(duration)
            currentNoteRef.current = null
            setCurrentNote(null)
            activeNoteIndexRef.current = -1
            setActiveNoteIndex(-1)
            return
        }

        animFrameRef.current = requestAnimationFrame(updateProgress)
    }, [duration, allNotes])

    const startPlayback = useCallback(async (fromOffset = 0) => {
        const midi = midiDataRef.current
        const instrument = instrumentRef.current
        const ctx = audioCtxRef.current

        if (!midi || !instrument || !ctx) return

        // Resume context if suspended
        if (ctx.state === 'suspended') {
            await ctx.resume()
        }

        stopScheduledNotes()

        const tempoMultiplier = 100 / tempo
        const now = ctx.currentTime
        playStartRef.current = now
        pauseOffsetRef.current = fromOffset
        isPlayingRef.current = true

        // Schedule all notes
        midi.tracks.forEach(track => {
            track.notes.forEach(note => {
                const noteStartInOriginal = note.time
                const noteDuration = note.duration

                // Adjust for tempo
                const adjustedStart = noteStartInOriginal * tempoMultiplier
                const adjustedDuration = noteDuration * tempoMultiplier

                // Skip notes that are before the current offset
                if (adjustedStart < fromOffset) return

                const delay = adjustedStart - fromOffset
                const scheduledTime = now + delay

                try {
                    // Cap velocity gain to prevent distortion/buggy clipping
                    const gainVal = Math.min(note.velocity * 1.5, 1.0)
                    const playedNote = instrument.play(note.midi, scheduledTime, {
                        duration: adjustedDuration,
                        gain: gainVal
                    })
                    if (playedNote) scheduledNotesRef.current.push(playedNote)
                } catch (e) {
                    // Skip unplayable notes
                }
            })
        })

        setIsPlaying(true)
        animFrameRef.current = requestAnimationFrame(updateProgress)
    }, [tempo, stopScheduledNotes, updateProgress])

    const pausePlayback = useCallback(() => {
        const ctx = audioCtxRef.current
        if (!ctx) return

        const elapsed = ctx.currentTime - playStartRef.current + pauseOffsetRef.current
        pauseOffsetRef.current = elapsed

        stopScheduledNotes()
        isPlayingRef.current = false
        setIsPlaying(false)

        if (animFrameRef.current) {
            cancelAnimationFrame(animFrameRef.current)
        }
    }, [stopScheduledNotes])

    const stopPlayback = useCallback(() => {
        stopScheduledNotes()
        isPlayingRef.current = false
        setIsPlaying(false)
        setProgress(0)
        setCurrentTime(0)
        pauseOffsetRef.current = 0
        playStartRef.current = 0
        currentNoteRef.current = null
        setCurrentNote(null)
        activeNoteIndexRef.current = -1
        setActiveNoteIndex(-1)

        if (animFrameRef.current) {
            cancelAnimationFrame(animFrameRef.current)
        }
    }, [stopScheduledNotes])

    const handlePlayPause = useCallback(() => {
        if (isPlaying) {
            pausePlayback()
        } else {
            startPlayback(pauseOffsetRef.current)
        }
    }, [isPlaying, pausePlayback, startPlayback])

    const handleStop = useCallback(() => {
        stopPlayback()
    }, [stopPlayback])

    const handleTempoChange = useCallback((e) => {
        const newTempo = parseInt(e.target.value)
        setTempo(newTempo)

        // If currently playing, restart with new tempo
        if (isPlaying) {
            const ctx = audioCtxRef.current
            if (ctx) {
                const elapsed = ctx.currentTime - playStartRef.current + pauseOffsetRef.current
                stopScheduledNotes()
                if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)

                // Restart from current position with new tempo
                setTimeout(() => startPlayback(elapsed), 50)
            }
        }
    }, [isPlaying, stopScheduledNotes, startPlayback])

    const handleProgressClick = useCallback((e) => {
        if (!duration) return
        const rect = e.currentTarget.getBoundingClientRect()
        const x = e.clientX - rect.left
        const pct = x / rect.width
        const seekTime = pct * duration

        stopPlayback()
        pauseOffsetRef.current = seekTime * (100 / tempo)
        setCurrentTime(seekTime)
        setProgress(pct * 100)

        if (isPlaying) {
            setTimeout(() => startPlayback(pauseOffsetRef.current), 50)
        }
    }, [duration, tempo, isPlaying, stopPlayback, startPlayback])

    const handleDownload = useCallback(() => {
        if (!midiDataRef.current) return

        const exportMidi = new Midi()
        const tempoMultiplier = 100 / tempo

        // Reconstruct a new MIDI using the selected tempo scales
        midiDataRef.current.tracks.forEach(track => {
            const newTrack = exportMidi.addTrack()
            newTrack.instrument.number = track.instrument.number

            track.notes.forEach(note => {
                newTrack.addNote({
                    midi: note.midi,
                    time: note.time * tempoMultiplier,
                    duration: note.duration * tempoMultiplier,
                    velocity: note.velocity
                })
            })
        })

        const midiArray = exportMidi.toArray()
        const blob = new Blob([midiArray], { type: 'audio/midi' })
        const url = URL.createObjectURL(blob)

        const a = document.createElement('a')
        a.href = url
        a.download = 'flutescore-output.mid'
        a.click()
        URL.revokeObjectURL(url)
    }, [tempo])

    // Time formatter
    const formatTime = (secs) => {
        const m = Math.floor(secs / 60)
        const s = Math.floor(secs % 60)
        return `${m}:${s.toString().padStart(2, '0')}`
    }

    const getNotesUrl = useCallback(() => {
        if (allNotes.length === 0) return null

        const STAFF_TOP = 20
        const LINE_SPACING = 12
        const STAFF_BOTTOM = STAFF_TOP + 4 * LINE_SPACING
        const NOTE_START_X = 60
        const NOTE_SPACING = 44
        const STAFF_HEIGHT = STAFF_BOTTOM + 30
        // Split notes into chunks (rows) exactly as they appear in the original source image
        let chunks = []
        if (systemBreaks && systemBreaks.length > 0) {
            let chunkStart = 0
            let breakIndex = 0

            for (let i = 0; i < allNotes.length; i++) {
                if (breakIndex < systemBreaks.length && allNotes[i].time >= systemBreaks[breakIndex]) {
                    if (i > chunkStart) {
                        chunks.push(allNotes.slice(chunkStart, i))
                    }
                    chunkStart = i
                    breakIndex++
                }
            }
            if (chunkStart < allNotes.length) {
                chunks.push(allNotes.slice(chunkStart))
            }
        } else {
            // Fallback: chunk every 15 notes if no print breaks found
            for (let i = 0; i < allNotes.length; i += 15) {
                chunks.push(allNotes.slice(i, i + 15))
            }
        }

        const svgs = chunks.map((chunk) => {
            const firstNoteTime = chunk.length > 0 ? chunk[0].time : 0;
            const lastNoteTime = chunk.length > 0 ? (chunk[chunk.length - 1].time - firstNoteTime) : 0;
            const rowWidth = NOTE_START_X + ((chunk.length - 1) * 15) + (lastNoteTime * 80) + 80

            // Generate staff lines
            const staffLines = [0, 1, 2, 3, 4].map(idx =>
                `<line x1="0" x2="${rowWidth}" y1="${STAFF_TOP + idx * LINE_SPACING}" y2="${STAFF_TOP + idx * LINE_SPACING}" />`
            ).join('')

            // Generate treble clef
            const clef = `<text x="10" y="${STAFF_BOTTOM + 6}" font-size="46" font-family="'Noto Music', 'Segoe UI Symbol', serif">&#119070;</text>`

            // Generate notes
            const notesSvg = chunk.map((note, index) => {
                const { staffPos, sharp, name } = midiToStaffInfo(note.midi)
                const localTime = note.time - firstNoteTime
                const noteX = NOTE_START_X + (index * 15) + (localTime * 80)
                const noteY = STAFF_BOTTOM - staffPos * (LINE_SPACING / 2)

                const bpm = midiDataRef.current ? (midiDataRef.current.header.tempos[0]?.bpm || 120) : 120
                const beats = note.duration / (60 / bpm)
                const isWhole = beats >= 3.5
                const isHalf = beats >= 1.5 && beats < 3.5
                const isEighth = beats >= 0.375 && beats < 0.75
                const isSixteenth = beats < 0.375

                let ledgers = ''
                if (staffPos <= -2) {
                    for (let p = -2; p >= staffPos; p -= 2) {
                        const y = STAFF_BOTTOM - p * (LINE_SPACING / 2)
                        ledgers += `<line class="ledger" x1="${noteX - 14}" x2="${noteX + 14}" y1="${y}" y2="${y}" stroke-width="1.5" />`
                    }
                }
                if (staffPos >= 10) {
                    for (let p = 10; p <= staffPos; p += 2) {
                        const y = STAFF_BOTTOM - p * (LINE_SPACING / 2)
                        ledgers += `<line class="ledger" x1="${noteX - 14}" x2="${noteX + 14}" y1="${y}" y2="${y}" stroke-width="1.5" />`
                    }
                }

                const stemUp = staffPos < 4
                let stem = ''
                if (!isWhole) {
                    stem = stemUp
                        ? `<line x1="${noteX + 6.5}" x2="${noteX + 6.5}" y1="${noteY}" y2="${noteY - 30}" stroke-width="1.5" stroke="currentColor"/>`
                        : `<line x1="${noteX - 6.5}" x2="${noteX - 6.5}" y1="${noteY}" y2="${noteY + 30}" stroke-width="1.5" stroke="currentColor"/>`

                    if (isEighth || isSixteenth) {
                        const flagY1 = stemUp ? noteY - 30 : noteY + 30;
                        const flagY2 = stemUp ? noteY - 5 : noteY + 5;
                        const flagCy = stemUp ? noteY - 20 : noteY + 20;
                        const flagStartX = stemUp ? noteX + 6.5 : noteX - 6.5;
                        const flagEndX = flagStartX + (stemUp ? 8.5 : 11.5)
                        stem += `<path d="M ${flagStartX} ${flagY1} Q ${flagEndX} ${flagCy} ${flagEndX} ${flagY2}" fill="none" stroke="currentColor" stroke-width="1.5" />`

                        if (isSixteenth) {
                            const flag2Y1 = stemUp ? noteY - 23 : noteY + 23;
                            const flag2Y2 = stemUp ? noteY + 2 : noteY - 2;
                            const flag2Cy = stemUp ? noteY - 13 : noteY + 13;
                            stem += `<path d="M ${flagStartX} ${flag2Y1} Q ${flagEndX} ${flag2Cy} ${flagEndX} ${flag2Y2}" fill="none" stroke="currentColor" strokeWidth="1.5" />`
                        }
                    }
                }

                const sharpText = sharp ? `<text class="sharp" x="${noteX - 17}" y="${noteY + 4}" font-size="13" font-family="serif" font-weight="bold">&#9839;</text>` : ''
                const headFill = (isWhole || isHalf) ? "white" : "currentColor"
                const headStroke = (isWhole || isHalf) ? 'stroke="currentColor" stroke-width="2"' : ''

                return `
                    <g class="note-group">
                        ${ledgers}
                        <ellipse cx="${noteX}" cy="${noteY}" rx="7" ry="5" transform="rotate(-12, ${noteX}, ${noteY})" fill="${headFill}" ${headStroke} />
                        ${stem}
                        ${sharpText}
                        <text class="note-name" x="${noteX}" y="${STAFF_BOTTOM + 22}" text-anchor="middle" font-size="10" font-family="'Inter', sans-serif">${name}</text>
                    </g>
                `
            }).join('')

            return `
                <div class="row">
                    <svg viewBox="0 0 ${rowWidth} ${STAFF_HEIGHT}" width="100%" height="auto">
                        <g class="staff-lines">${staffLines}</g>
                        <g class="clef">${clef}</g>
                        <g class="notes">${notesSvg}</g>
                    </svg>
                </div>
            `
        }).join('')

        const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>FluteScore - Exported Notes</title>
    <style>
        body {
            background-color: #e5e7eb;
            margin: 0;
            padding: 40px;
            font-family: 'Inter', sans-serif;
            display: flex;
            justify-content: center;
        }
        .page {
            background: #ffffff;
            box-shadow: 0 10px 40px rgba(0,0,0,0.1);
            padding: 60px;
            border-radius: 4px;
            max-width: 900px;
            width: 100%;
        }
        .title {
            text-align: center;
            color: #1a1a2e;
            margin-bottom: 10px;
            font-weight: 600;
            font-size: 2rem;
            letter-spacing: -0.02em;
        }
        .meta-info {
            text-align: center;
            color: #64748b;
            font-size: 0.95rem;
            margin-bottom: 60px;
        }
        .score-grid {
            display: flex;
            flex-direction: column;
            gap: 64px;
        }
        .row {
            width: 100%;
        }
        svg {
            display: block;
            color: #1e293b; 
        }
        line {
            stroke: #1e293b;
        }
        .staff-lines line {
            opacity: 0.25;
            stroke-width: 1;
        }
        .clef text {
            fill: #1e293b;
            opacity: 0.6;
        }
        .note-group ellipse {
            fill: #1e293b;
        }
        .note-group text.sharp {
            fill: #1e293b;
        }
        .note-group text.note-name {
            fill: #64748b;
            font-weight: 500;
        }
        .ledger {
            opacity: 0.4;
        }
    </style>
</head>
<body>
    <div class="page">
        <h1 class="title">FluteScore</h1>
        <div class="meta-info">Exported Sheet Music • ${allNotes.length} Notes</div>
        
        <div class="score-grid">
            ${svgs}
        </div>
    </div>
</body>
</html>
        `.trim();

        const blob = new Blob([htmlContent], { type: 'text/html' })
        return URL.createObjectURL(blob)
    }, [allNotes])

    const handleDownloadNotes = useCallback(() => {
        const url = getNotesUrl()
        if (!url) return
        const a = document.createElement('a')
        a.href = url
        a.download = 'flutescore-notes-sheet.html'
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, [getNotesUrl])

    const handleOpenNotes = useCallback(() => {
        const url = getNotesUrl()
        if (!url) return
        window.open(url, '_blank')
    }, [getNotesUrl])

    // Visualizer bars
    const bars = Array.from({ length: 20 }, (_, i) => ({
        height: `${6 + Math.random() * 26}px`
    }))

    if (error) {
        return (
            <div className="player">
                <div className="status-message status-message--error">
                    <span className="status-message__icon">❌</span>
                    <span>{error}</span>
                </div>
                <div style={{ marginTop: 16, textAlign: 'center' }}>
                    <button className="btn btn--secondary" onClick={onReset}>
                        ← Try Another Score
                    </button>
                </div>
            </div>
        )
    }

    if (isLoading) {
        return (
            <div className="processing">
                <div className="processing__spinner" />
                <p className="processing__text">Loading flute instrument…</p>
            </div>
        )
    }

    const tempoValue = midiDataRef.current ? Math.round(midiDataRef.current.header.tempos[0]?.bpm || 120) : 120

    return (
        <div className="player">
            <div className="player__header">
                <div className="player__title">
                    🎵 Now Playing
                </div>
                <span className="player__instrument">🎶 Flute</span>
            </div>

            {/* Floating Note Presenter Overlay */}
            <div className="note-presenter-overlay">
                <NoteStaff midiNote={currentNote} />
            </div>

            {/* Full Note Sheet */}
            <NoteSheet
                notes={allNotes}
                activeNoteIndex={activeNoteIndex}
                isPlaying={isPlaying}
                tempo={tempoValue}
            />

            {/* Audio Visualizer */}
            <div className={`visualizer ${isPlaying ? 'visualizer--active' : ''}`}>
                {bars.map((bar, i) => (
                    <div
                        key={i}
                        className="visualizer__bar"
                        style={{
                            height: isPlaying ? undefined : '4px',
                            '--bar-height': bar.height,
                            animationDelay: `${i * 0.05}s`
                        }}
                    />
                ))}
            </div>

            {/* Progress Bar */}
            <div className="player__progress">
                <div className="player__progress-bar" onClick={handleProgressClick}>
                    <div
                        className="player__progress-fill"
                        style={{ width: `${progress}%` }}
                    />
                </div>
                <div className="player__time">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(duration)}</span>
                </div>
            </div>

            {/* Playback Controls */}
            <div className="player__controls">
                <button
                    className="btn btn--secondary btn--icon"
                    onClick={handleStop}
                    title="Stop"
                >
                    ⏹
                </button>
                <button
                    className="btn btn--primary btn--icon btn--play"
                    onClick={handlePlayPause}
                    title={isPlaying ? 'Pause' : 'Play'}
                >
                    {isPlaying ? '⏸' : '▶'}
                </button>
                <button
                    className="btn btn--secondary btn--icon"
                    onClick={onReset}
                    title="New Score"
                >
                    🔄
                </button>
            </div>

            {/* Tempo Control */}
            <div className="player__tempo">
                <span className="player__tempo-label">🎚️ Tempo</span>
                <input
                    type="range"
                    className="player__tempo-slider"
                    min={50}
                    max={150}
                    value={tempo}
                    onChange={handleTempoChange}
                />
                <span className="player__tempo-value">{tempo}%</span>
            </div>

            {/* Download & Export */}
            <div className="player__download">
                <button className="btn btn--secondary" onClick={handleDownload}>
                    💾 Download MIDI
                </button>
                <button className="btn btn--secondary" onClick={handleDownloadNotes}>
                    ↓ Download Notes
                </button>
                <button className="btn btn--primary" onClick={handleOpenNotes}>
                    📄 Open Note Page
                </button>
                {originalUrl && (
                    <button className="btn btn--primary" onClick={() => window.open(originalUrl, '_blank')} style={{ background: 'var(--accent-secondary, #10b981)' }}>
                        🖼️ Original Score
                    </button>
                )}
            </div>
        </div>
    )
}
