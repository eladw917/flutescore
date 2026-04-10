import { useMemo } from 'react'

// Mapping from chromatic index (0-11) to diatonic step within an octave
const DIATONIC_POS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]
const IS_SHARP = [false, true, false, true, false, false, true, false, true, false, true, false]
const NOTE_LETTERS = ['C', '', 'D', '', 'E', 'F', '', 'G', '', 'A', '', 'B']

export function midiToStaffInfo(midiNote) {
    const octave = Math.floor(midiNote / 12) - 1
    const chromatic = midiNote % 12

    // Diatonic position relative to E4 (bottom line of treble clef)
    const absoluteDiatonic = octave * 7 + DIATONIC_POS[chromatic]
    const e4Diatonic = 4 * 7 + 2 // E in octave 4 = position 30
    const staffPos = absoluteDiatonic - e4Diatonic

    // Note name
    const letter = NOTE_LETTERS[chromatic] || NOTE_LETTERS[chromatic - 1]
    const sharp = IS_SHARP[chromatic]
    const name = `${sharp ? NOTE_LETTERS[chromatic - 1] : NOTE_LETTERS[chromatic]}${sharp ? '♯' : ''}${octave}`

    return { staffPos, sharp, name }
}

export default function NoteStaff({ midiNote }) {
    const staffConfig = useMemo(() => {
        const staffTop = 20         // y of top staff line (F5)
        const lineSpacing = 12      // pixels between staff lines
        const staffBottom = staffTop + 4 * lineSpacing  // y of bottom line (E4)

        return { staffTop, lineSpacing, staffBottom }
    }, [])

    const noteData = useMemo(() => {
        if (midiNote == null) return null

        const { staffPos, sharp, name } = midiToStaffInfo(midiNote)
        const { staffBottom, lineSpacing } = staffConfig

        // y position: bottom line (staffPos 0) = staffBottom, each step up = -(lineSpacing/2)
        const noteY = staffBottom - staffPos * (lineSpacing / 2)

        // Ledger lines
        const ledgerYs = []
        if (staffPos <= -2) {
            for (let p = -2; p >= staffPos; p -= 2) {
                ledgerYs.push(staffBottom - p * (lineSpacing / 2))
            }
        }
        if (staffPos >= 10) {
            for (let p = 10; p <= staffPos; p += 2) {
                ledgerYs.push(staffBottom - p * (lineSpacing / 2))
            }
        }

        // Stem direction: below middle line (B4, pos 4) → stem up; on/above → stem down
        const stemUp = staffPos < 4

        return { staffPos, sharp, name, noteY, ledgerYs, stemUp }
    }, [midiNote, staffConfig])

    const { staffTop, lineSpacing, staffBottom } = staffConfig
    const noteX = 100   // horizontal center of the note
    const svgWidth = 160
    const svgHeight = staffBottom + 30

    return (
        <div className="note-staff" id="note-staff-display">
            <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="note-staff__svg"
                role="img"
                aria-label={noteData ? `Currently playing: ${noteData.name}` : 'Musical staff'}
            >
                {/* Staff lines */}
                {[0, 1, 2, 3, 4].map(i => (
                    <line
                        key={i}
                        x1="15" x2={svgWidth - 15}
                        y1={staffTop + i * lineSpacing}
                        y2={staffTop + i * lineSpacing}
                        stroke="rgba(255,255,255,0.25)"
                        strokeWidth="1"
                    />
                ))}

                {/* Treble clef */}
                <text
                    x="22"
                    y={staffBottom + 6}
                    fontSize="46"
                    fill="rgba(255,255,255,0.45)"
                    fontFamily="'Noto Music', 'Segoe UI Symbol', serif"
                >
                    𝄞
                </text>

                {noteData && (
                    <g className="note-staff__note" key={midiNote}>
                        {/* Ledger lines */}
                        {noteData.ledgerYs.map((y, i) => (
                            <line
                                key={`ledger-${i}`}
                                x1={noteX - 16}
                                x2={noteX + 16}
                                y1={y} y2={y}
                                stroke="rgba(255,255,255,0.35)"
                                strokeWidth="1"
                            />
                        ))}

                        {/* Note head (filled, slightly tilted ellipse) */}
                        <ellipse
                            cx={noteX}
                            cy={noteData.noteY}
                            rx="8"
                            ry="5.5"
                            fill="var(--accent-secondary, #5de0c1)"
                            transform={`rotate(-12, ${noteX}, ${noteData.noteY})`}
                            className="note-staff__head"
                        />

                        {/* Note stem */}
                        {noteData.stemUp ? (
                            <line
                                x1={noteX + 7.5} x2={noteX + 7.5}
                                y1={noteData.noteY}
                                y2={noteData.noteY - 34}
                                stroke="var(--accent-secondary, #5de0c1)"
                                strokeWidth="1.8"
                            />
                        ) : (
                            <line
                                x1={noteX - 7.5} x2={noteX - 7.5}
                                y1={noteData.noteY}
                                y2={noteData.noteY + 34}
                                stroke="var(--accent-secondary, #5de0c1)"
                                strokeWidth="1.8"
                            />
                        )}

                        {/* Sharp symbol */}
                        {noteData.sharp && (
                            <text
                                x={noteX - 20}
                                y={noteData.noteY + 5}
                                fontSize="16"
                                fill="var(--warning, #fbbf24)"
                                fontFamily="serif"
                                fontWeight="bold"
                            >
                                ♯
                            </text>
                        )}

                        {/* Note name label */}
                        <text
                            x={noteX}
                            y={staffBottom + 22}
                            textAnchor="middle"
                            fontSize="11"
                            fill="var(--text-secondary, rgba(255,255,255,0.6))"
                            fontFamily="'Inter', sans-serif"
                            fontWeight="500"
                        >
                            {noteData.name}
                        </text>
                    </g>
                )}

                {/* "No note" indicator when empty */}
                {!noteData && (
                    <text
                        x={svgWidth / 2}
                        y={staffBottom + 22}
                        textAnchor="middle"
                        fontSize="10"
                        fill="var(--text-muted, rgba(255,255,255,0.3))"
                        fontFamily="'Inter', sans-serif"
                    >
                        Waiting for notes…
                    </text>
                )}
            </svg>
        </div>
    )
}
