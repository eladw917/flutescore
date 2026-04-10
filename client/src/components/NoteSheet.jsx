import { useMemo, useRef, useEffect } from 'react'
import { midiToStaffInfo } from './NoteStaff'

const STAFF_TOP = 20
const LINE_SPACING = 12
const STAFF_BOTTOM = STAFF_TOP + 4 * LINE_SPACING
const NOTE_START_X = 60
// We no longer use a rigid grid spacing, we calculate dynamically into noteX
const STAFF_HEIGHT = STAFF_BOTTOM + 30
const CLEF_WIDTH = 50

export default function NoteSheet({ notes, activeNoteIndex, isPlaying, tempo = 120 }) {
    const containerRef = useRef(null)

    // Flatten and sort all notes from tracks
    const sortedNotes = useMemo(() => {
        if (!notes || notes.length === 0) return []
        return [...notes].sort((a, b) => a.time - b.time)
    }, [notes])

    // Compute staff info for each note
    const noteItems = useMemo(() => {
        return sortedNotes.map((note, i) => {
            const { staffPos, sharp, name } = midiToStaffInfo(note.midi)
            // Proportional spacing: 15px minimum margin + 80px per second elapsed
            const noteX = NOTE_START_X + (i * 15) + (note.time * 80)
            const noteY = STAFF_BOTTOM - staffPos * (LINE_SPACING / 2)

            // Ledger lines
            const ledgerYs = []
            if (staffPos <= -2) {
                for (let p = -2; p >= staffPos; p -= 2) {
                    ledgerYs.push(STAFF_BOTTOM - p * (LINE_SPACING / 2))
                }
            }
            if (staffPos >= 10) {
                for (let p = 10; p <= staffPos; p += 2) {
                    ledgerYs.push(STAFF_BOTTOM - p * (LINE_SPACING / 2))
                }
            }

            const stemUp = staffPos < 4

            const beats = note.duration / (60 / tempo)
            const isWhole = beats >= 3.5
            const isHalf = beats >= 1.5 && beats < 3.5
            const isQuarter = beats >= 0.75 && beats < 1.5
            const isEighth = beats >= 0.375 && beats < 0.75
            const isSixteenth = beats < 0.375

            return {
                ...note,
                index: i,
                staffPos, sharp, name,
                noteX, noteY, ledgerYs, stemUp,
                isWhole, isHalf, isQuarter, isEighth, isSixteenth
            }
        })
    }, [sortedNotes])

    const currentNoteIndex = activeNoteIndex != null ? activeNoteIndex : -1;

    // Auto-scroll to keep current note visible
    useEffect(() => {
        if (currentNoteIndex < 0 || !containerRef.current) return
        const n = noteItems[currentNoteIndex]
        if (!n) return
        const container = containerRef.current
        const containerWidth = container.clientWidth
        const targetScroll = n.noteX - containerWidth / 2

        container.scrollTo({
            left: Math.max(0, targetScroll),
            behavior: isPlaying ? 'smooth' : 'auto'
        })
    }, [currentNoteIndex, isPlaying])

    const lastNote = noteItems.length > 0 ? noteItems[noteItems.length - 1] : null
    const svgWidth = Math.max(300, lastNote ? lastNote.noteX + 80 : 300)

    if (noteItems.length === 0) {
        return (
            <div className="note-sheet" id="note-sheet-display">
                <div className="note-sheet__empty">
                    No notes detected in this score.
                </div>
            </div>
        )
    }

    return (
        <div className="note-sheet" id="note-sheet-display" ref={containerRef}>
            <svg
                viewBox={`0 0 ${svgWidth} ${STAFF_HEIGHT}`}
                className="note-sheet__svg"
                style={{ width: svgWidth, minWidth: '100%' }}
                role="img"
                aria-label="Full score note sheet"
            >
                {/* Staff lines spanning full width */}
                {[0, 1, 2, 3, 4].map(i => (
                    <line
                        key={`staff-${i}`}
                        x1="0" x2={svgWidth}
                        y1={STAFF_TOP + i * LINE_SPACING}
                        y2={STAFF_TOP + i * LINE_SPACING}
                        stroke="rgba(255,255,255,0.18)"
                        strokeWidth="1"
                    />
                ))}

                {/* Treble clef */}
                <text
                    x="10"
                    y={STAFF_BOTTOM + 6}
                    fontSize="46"
                    fill="rgba(255,255,255,0.35)"
                    fontFamily="'Noto Music', 'Segoe UI Symbol', serif"
                >
                    𝄞
                </text>

                {/* All notes */}
                {noteItems.map((item, i) => {
                    let noteClass = 'note-sheet__note'
                    if (i === currentNoteIndex) {
                        noteClass += ' note-sheet__note--active'
                    } else if (currentNoteIndex >= 0 && i < currentNoteIndex) {
                        noteClass += ' note-sheet__note--past'
                    }

                    return (
                        <g key={i} className={noteClass}>
                            {/* Ledger lines */}
                            {item.ledgerYs.map((y, li) => (
                                <line
                                    key={`ledger-${li}`}
                                    x1={item.noteX - 14}
                                    x2={item.noteX + 14}
                                    y1={y} y2={y}
                                    stroke="rgba(255,255,255,0.25)"
                                    strokeWidth="1"
                                />
                            ))}

                            {/* Note head */}
                            <ellipse
                                cx={item.noteX}
                                cy={item.noteY}
                                rx="7"
                                ry="5"
                                fill={(item.isWhole || item.isHalf) ? "var(--bg-glass)" : "currentColor"}
                                stroke="currentColor"
                                strokeWidth={(item.isWhole || item.isHalf) ? 2 : 0}
                                transform={`rotate(-12, ${item.noteX}, ${item.noteY})`}
                                className="note-sheet__head"
                            />

                            {/* Stem (omitted for whole notes) */}
                            {!item.isWhole && (
                                item.stemUp ? (
                                    <>
                                        <line
                                            x1={item.noteX + 6.5} x2={item.noteX + 6.5}
                                            y1={item.noteY}
                                            y2={item.noteY - 30}
                                            stroke="currentColor"
                                            strokeWidth="1.5"
                                        />
                                        {item.isEighth && (
                                            <path d={`M ${item.noteX + 6.5} ${item.noteY - 30} Q ${item.noteX + 15} ${item.noteY - 20} ${item.noteX + 15} ${item.noteY - 5}`} fill="none" stroke="currentColor" strokeWidth="1.5" />
                                        )}
                                        {item.isSixteenth && (
                                            <>
                                                <path d={`M ${item.noteX + 6.5} ${item.noteY - 30} Q ${item.noteX + 15} ${item.noteY - 20} ${item.noteX + 15} ${item.noteY - 5}`} fill="none" stroke="currentColor" strokeWidth="1.5" />
                                                <path d={`M ${item.noteX + 6.5} ${item.noteY - 23} Q ${item.noteX + 15} ${item.noteY - 13} ${item.noteX + 15} ${item.noteY + 2}`} fill="none" stroke="currentColor" strokeWidth="1.5" />
                                            </>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        <line
                                            x1={item.noteX - 6.5} x2={item.noteX - 6.5}
                                            y1={item.noteY}
                                            y2={item.noteY + 30}
                                            stroke="currentColor"
                                            strokeWidth="1.5"
                                        />
                                        {item.isEighth && (
                                            <path d={`M ${item.noteX - 6.5} ${item.noteY + 30} Q ${item.noteX + 5} ${item.noteY + 20} ${item.noteX + 5} ${item.noteY + 5}`} fill="none" stroke="currentColor" strokeWidth="1.5" />
                                        )}
                                        {item.isSixteenth && (
                                            <>
                                                <path d={`M ${item.noteX - 6.5} ${item.noteY + 30} Q ${item.noteX + 5} ${item.noteY + 20} ${item.noteX + 5} ${item.noteY + 5}`} fill="none" stroke="currentColor" strokeWidth="1.5" />
                                                <path d={`M ${item.noteX - 6.5} ${item.noteY + 23} Q ${item.noteX + 5} ${item.noteY + 13} ${item.noteX + 5} ${item.noteY - 2}`} fill="none" stroke="currentColor" strokeWidth="1.5" />
                                            </>
                                        )}
                                    </>
                                )
                            )}

                            {/* Sharp symbol */}
                            {item.sharp && (
                                <text
                                    x={item.noteX - 17}
                                    y={item.noteY + 4}
                                    fontSize="13"
                                    fill="var(--warning, #fbbf24)"
                                    fontFamily="serif"
                                    fontWeight="bold"
                                >
                                    ♯
                                </text>
                            )}

                            {/* Note name below */}
                            <text
                                x={item.noteX}
                                y={STAFF_BOTTOM + 22}
                                textAnchor="middle"
                                fontSize="8"
                                fill="currentColor"
                                fontFamily="'Inter', sans-serif"
                                fontWeight="500"
                                opacity="0.7"
                            >
                                {item.name}
                            </text>
                        </g>
                    )
                })}

                {/* Playback position indicator */}
                {currentNoteIndex >= 0 && (
                    <line
                        x1={noteItems[currentNoteIndex].noteX}
                        x2={noteItems[currentNoteIndex].noteX}
                        y1={STAFF_TOP - 8}
                        y2={STAFF_BOTTOM + 8}
                        stroke="var(--accent-primary, #7c5bf5)"
                        strokeWidth="2"
                        opacity="0.5"
                        className="note-sheet__cursor"
                    />
                )}
            </svg>
        </div>
    )
}
