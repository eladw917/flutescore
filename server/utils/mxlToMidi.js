/**
 * MusicXML (.mxl) to MIDI converter
 * 
 * Parses MusicXML and generates a standard MIDI file.
 * This handles the conversion since Audiveris only exports MusicXML, not MIDI directly.
 */

const fs = require('fs');
const path = require('path');
const { parseString } = require('xml2js');
const AdmZip = require('adm-zip'); // .mxl files are ZIP archives

/**
 * Convert a MusicXML (.mxl or .xml) file to MIDI
 */
async function convertMusicXMLToMidi(mxlPath, outputMidiPath) {
    // Read the MusicXML content
    let xmlContent;

    if (mxlPath.endsWith('.mxl')) {
        // .mxl is a ZIP-compressed MusicXML
        xmlContent = extractXmlFromMxl(mxlPath);
    } else {
        xmlContent = fs.readFileSync(mxlPath, 'utf-8');
    }

    // Parse XML
    const parsed = await parseXml(xmlContent);

    // Extract musical data
    const scoreData = extractScoreData(parsed);

    // Generate MIDI
    const midiBuffer = generateMidi(scoreData);

    // Calculate system break times in seconds
    const systemBreaks = scoreData.systemBreaks.map(tick => {
        return (tick / scoreData.divisions) * (60 / scoreData.tempo);
    });

    // Write MIDI file
    fs.writeFileSync(outputMidiPath, midiBuffer);

    return { midiPath: outputMidiPath, tempo: scoreData.tempo, systemBreaks };
}

/**
 * Extract XML content from .mxl (ZIP) archive
 */
function extractXmlFromMxl(mxlPath) {
    const zip = new AdmZip(mxlPath);
    const entries = zip.getEntries();

    // Look for the main XML file
    for (const entry of entries) {
        if (entry.entryName.endsWith('.xml') && !entry.entryName.startsWith('META-INF')) {
            return entry.getData().toString('utf-8');
        }
    }

    // Fallback: try container.xml to find the rootfile
    const container = entries.find(e => e.entryName.includes('container.xml'));
    if (container) {
        const containerXml = container.getData().toString('utf-8');
        const match = containerXml.match(/full-path="([^"]+)"/);
        if (match) {
            const rootEntry = entries.find(e => e.entryName === match[1]);
            if (rootEntry) return rootEntry.getData().toString('utf-8');
        }
    }

    throw new Error('Could not find MusicXML content inside MXL archive');
}

/**
 * Parse XML string to JS object
 */
function parseXml(xmlString) {
    return new Promise((resolve, reject) => {
        parseString(xmlString, { explicitArray: false, mergeAttrs: true }, (err, result) => {
            if (err) reject(new Error(`XML parsing failed: ${err.message}`));
            else resolve(result);
        });
    });
}

/**
 * Extract musical data from parsed MusicXML
 */
function extractScoreData(parsed) {
    const score = parsed['score-partwise'] || parsed['score-timewise'];
    if (!score) throw new Error('Invalid MusicXML: no score element found');

    const parts = Array.isArray(score.part) ? score.part : [score.part];
    const data = {
        tempo: 120, // default BPM
        divisions: 1,
        notes: [],
        timeSignature: { beats: 4, beatType: 4 },
        systemBreaks: []
    };

    for (const part of parts) {
        if (!part) continue;
        const measures = Array.isArray(part.measure) ? part.measure : [part.measure];
        let currentTick = 0;

        for (const measure of measures) {
            if (!measure) continue;

            // Check for visual print boundaries (like new rows/systems)
            if (measure.print && (measure.print['new-system'] === 'yes' || measure.print['new-page'] === 'yes')) {
                // Ignore the very first measure which is always a new system
                if (currentTick > 0) data.systemBreaks.push(currentTick);
            }

            // Check for attributes (divisions, time sig, tempo)
            if (measure.attributes) {
                const attrs = measure.attributes;
                if (attrs.divisions) {
                    data.divisions = parseInt(attrs.divisions) || 1;
                }
                if (attrs.time) {
                    data.timeSignature.beats = parseInt(attrs.time.beats) || 4;
                    data.timeSignature.beatType = parseInt(attrs.time['beat-type']) || 4;
                }
            }

            // Check for tempo in direction
            if (measure.direction) {
                const dirs = Array.isArray(measure.direction) ? measure.direction : [measure.direction];
                for (const dir of dirs) {
                    // 1. Explicit sound tempo
                    if (dir.sound && dir.sound.tempo) {
                        data.tempo = parseFloat(dir.sound.tempo) || data.tempo;
                    }

                    if (dir['direction-type']) {
                        const dTypes = Array.isArray(dir['direction-type']) ? dir['direction-type'] : [dir['direction-type']];

                        for (const dType of dTypes) {
                            // 2. Metronome per-minute
                            if (dType.metronome && dType.metronome['per-minute']) {
                                const bpm = parseFloat(dType.metronome['per-minute']);
                                if (!isNaN(bpm)) data.tempo = bpm;
                            }

                            // 3. Textual markings in words
                            if (dType.words) {
                                const wordText = typeof dType.words === 'string' ? dType.words : (dType.words._ || '');
                                if (wordText) {
                                    const textToLower = wordText.toLowerCase();

                                    // Explicit regex match e.g. "Tempo: 80" or "q=120"
                                    const tempoMatch = textToLower.match(/tempo\s*[:=]?\s*(\d+)/) || textToLower.match(/[A-Za-z]?\s*=\s*(\d+)/);
                                    if (tempoMatch && tempoMatch[1]) {
                                        data.tempo = parseFloat(tempoMatch[1]);
                                    } else {
                                        // Dictionary fallback
                                        const termMap = {
                                            'largo': 50, 'lento': 52, 'larghetto': 60, 'adagio': 70,
                                            'andante': 76, 'moderato': 108, 'allegro': 130,
                                            'vivace': 156, 'presto': 168
                                        };
                                        for (const term in termMap) {
                                            if (textToLower.includes(term)) {
                                                data.tempo = termMap[term];
                                                break;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Process notes
            const noteElements = measure.note ? (Array.isArray(measure.note) ? measure.note : [measure.note]) : [];

            for (const note of noteElements) {
                if (!note) continue;

                const duration = parseInt(note.duration) || data.divisions;

                // Skip rests
                if (note.rest !== undefined) {
                    if (!note.chord) {
                        currentTick += duration;
                    }
                    continue;
                }

                // Get pitch
                if (note.pitch) {
                    const midiNote = pitchToMidi(note.pitch);
                    const isChord = note.chord !== undefined;

                    if (!isChord) {
                        // For non-chord notes, advance the tick
                    }

                    data.notes.push({
                        midi: midiNote,
                        time: isChord ? currentTick - duration : currentTick,
                        duration: duration,
                        velocity: 80
                    });

                    if (!isChord) {
                        currentTick += duration;
                    }
                } else {
                    if (!note.chord) {
                        currentTick += duration;
                    }
                }
            }
        }
    }

    return data;
}

/**
 * Convert MusicXML pitch to MIDI note number
 */
function pitchToMidi(pitch) {
    const stepMap = { 'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11 };
    const step = pitch.step || 'C';
    const octave = parseInt(pitch.octave) || 4;
    const alter = parseInt(pitch.alter) || 0;

    return (octave + 1) * 12 + (stepMap[step] || 0) + alter;
}

/**
 * Generate a standard MIDI file (Format 0) buffer
 */
function generateMidi(scoreData) {
    const ticksPerBeat = scoreData.divisions * 1; // Use divisions as ticks per beat
    const microsecondsPerBeat = Math.round(60000000 / scoreData.tempo);

    const trackData = [];

    // Tempo meta event
    trackData.push(
        0x00,                                   // Delta time
        0xFF, 0x51, 0x03,                       // Tempo meta event
        (microsecondsPerBeat >> 16) & 0xFF,
        (microsecondsPerBeat >> 8) & 0xFF,
        microsecondsPerBeat & 0xFF
    );

    // Time signature meta event
    trackData.push(
        0x00,                                   // Delta time
        0xFF, 0x58, 0x04,                       // Time sig meta event
        scoreData.timeSignature.beats,
        Math.log2(scoreData.timeSignature.beatType),
        24, 8
    );

    // Program change to Flute (Program 73 = 0x49, but MIDI is 0-indexed so 72 = 0x48)
    trackData.push(
        0x00,
        0xC0, 0x49  // Channel 0, Program 73 (Flute)
    );

    // Sort notes by time
    const sortedNotes = [...scoreData.notes].sort((a, b) => a.time - b.time);

    // Build note events
    const events = [];
    for (const note of sortedNotes) {
        events.push({ tick: note.time, type: 'on', midi: note.midi, velocity: note.velocity });
        events.push({ tick: note.time + note.duration, type: 'off', midi: note.midi, velocity: 0 });
    }
    events.sort((a, b) => a.tick - b.tick || (a.type === 'off' ? -1 : 1));

    let lastTick = 0;
    for (const evt of events) {
        const delta = evt.tick - lastTick;
        const deltaBytes = writeVariableLength(delta);
        trackData.push(...deltaBytes);

        if (evt.type === 'on') {
            trackData.push(0x90, evt.midi & 0x7F, evt.velocity & 0x7F);
        } else {
            trackData.push(0x80, evt.midi & 0x7F, 0x00);
        }
        lastTick = evt.tick;
    }

    // End of track
    trackData.push(0x00, 0xFF, 0x2F, 0x00);

    // Build complete MIDI file
    const header = buildMidiHeader(1, ticksPerBeat);
    const track = buildMidiTrack(trackData);

    return Buffer.concat([header, track]);
}

/**
 * Write variable-length quantity for MIDI
 */
function writeVariableLength(value) {
    if (value < 0) value = 0;
    const bytes = [];
    bytes.unshift(value & 0x7F);
    value >>= 7;
    while (value > 0) {
        bytes.unshift((value & 0x7F) | 0x80);
        value >>= 7;
    }
    return bytes;
}

/**
 * Build MIDI file header
 */
function buildMidiHeader(numTracks, ticksPerBeat) {
    const buf = Buffer.alloc(14);
    buf.write('MThd', 0);          // Header chunk ID
    buf.writeUInt32BE(6, 4);       // Header length
    buf.writeUInt16BE(0, 8);       // Format 0
    buf.writeUInt16BE(numTracks, 10); // Number of tracks
    buf.writeUInt16BE(ticksPerBeat, 12); // Ticks per beat
    return buf;
}

/**
 * Build MIDI track chunk
 */
function buildMidiTrack(data) {
    const trackBytes = Buffer.from(data);
    const header = Buffer.alloc(8);
    header.write('MTrk', 0);
    header.writeUInt32BE(trackBytes.length, 4);
    return Buffer.concat([header, trackBytes]);
}

module.exports = { convertMusicXMLToMidi };
