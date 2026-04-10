import { useState, useCallback } from 'react'
import './App.css'
import UploadZone from './components/UploadZone'
import MidiPlayer from './components/MidiPlayer'
import StatusMessage from './components/StatusMessage'

const API_URL = '' // Uses Vite proxy (see vite.config.js)

function App() {
    const [file, setFile] = useState(null)
    const [status, setStatus] = useState(null) // { type: 'info'|'success'|'error'|'warning', message: string }
    const [processing, setProcessing] = useState(false)
    const [midiUrl, setMidiUrl] = useState(null)
    const [originalUrl, setOriginalUrl] = useState(null)
    const [systemBreaks, setSystemBreaks] = useState([])

    const handleFileSelect = useCallback((selectedFile) => {
        setFile(selectedFile)
        setMidiUrl(null)
        setOriginalUrl(null)
        setSystemBreaks([])
        setStatus(null)
    }, [])

    const handleUpload = useCallback(async () => {
        if (!file) return

        setProcessing(true)
        setStatus({ type: 'info', message: 'Uploading sheet music...' })
        setMidiUrl(null)

        const formData = new FormData()
        formData.append('score', file)

        try {
            setStatus({ type: 'info', message: 'Processing with Audiveris… This may take a moment.' })

            const response = await fetch(`${API_URL}/api/analyze-score`, {
                method: 'POST',
                body: formData,
            })

            const data = await response.json()

            if (!response.ok || !data.success) {
                throw new Error(data.error || 'Failed to process sheet music')
            }

            setMidiUrl(`${API_URL}${data.midiUrl}`)
            if (data.originalUrl) setOriginalUrl(`${API_URL}${data.originalUrl}`)
            setSystemBreaks(data.systemBreaks || [])

            setStatus({
                type: 'success',
                message: `Score analyzed successfully! Tempo: ${data.tempo || 120} BPM (${data.processingTime})`
            })
        } catch (err) {
            setStatus({
                type: 'error',
                message: err.message || 'An error occurred while processing your sheet music.'
            })
        } finally {
            setProcessing(false)
        }
    }, [file])

    const handleLatestScan = useCallback(async () => {
        setProcessing(true)
        setFile(null)
        setMidiUrl(null)
        setStatus({ type: 'info', message: 'Looking for the latest scan…' })

        try {
            setStatus({ type: 'info', message: 'Processing latest scan with Audiveris… This may take a moment.' })

            const response = await fetch(`${API_URL}/api/latest-scan`, {
                method: 'POST',
            })

            const data = await response.json()

            if (!response.ok || !data.success) {
                throw new Error(data.error || 'Failed to process latest scan')
            }

            setMidiUrl(`${API_URL}${data.midiUrl}`)
            if (data.originalUrl) setOriginalUrl(`${API_URL}${data.originalUrl}`)
            setSystemBreaks(data.systemBreaks || [])

            setStatus({
                type: 'success',
                message: `"${data.sourceFile}" analyzed successfully! Tempo: ${data.tempo || 120} BPM (${data.processingTime})`
            })
        } catch (err) {
            setStatus({
                type: 'error',
                message: err.message || 'An error occurred while processing the latest scan.'
            })
        } finally {
            setProcessing(false)
        }
    }, [])

    const handleReset = useCallback(() => {
        setFile(null)
        setMidiUrl(null)
        setOriginalUrl(null)
        setSystemBreaks([])
        setStatus(null)
        setProcessing(false)
    }, [])

    return (
        <>
            {!midiUrl && (
                <header className="app-header">
                    <div className="app-header__icon">🎵</div>
                    <h1 className="app-header__title">FluteScore</h1>
                    <p className="app-header__subtitle">Upload Sheet Music — Hear It as Flute</p>
                </header>
            )}

            <main className="app-main">
                {status && <StatusMessage type={status.type} message={status.message} />}

                {!midiUrl && (
                    <div className="glass-card">
                        {processing ? (
                            <div className="processing">
                                <div className="processing__spinner" />
                                <p className="processing__text">
                                    Processing with <strong>Audiveris</strong>…
                                </p>
                                <p className="processing__text" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                    Optical Music Recognition in progress
                                </p>
                            </div>
                        ) : (
                            <UploadZone
                                file={file}
                                onFileSelect={handleFileSelect}
                                onUpload={handleUpload}
                                onReset={handleReset}
                                onLatestScan={handleLatestScan}
                                onCachedSelect={(c) => {
                                    setMidiUrl(`${API_URL}/output/${c.midiFilename}`)
                                    if (c.originalUrl) setOriginalUrl(`${API_URL}${c.originalUrl}`)
                                    setSystemBreaks(c.systemBreaks || [])
                                    setStatus({ type: 'success', message: `Loaded ${c.name} from cache.` })
                                }}
                            />
                        )}
                    </div>
                )}

                {midiUrl && (
                    <div className="glass-card">
                        <MidiPlayer midiUrl={midiUrl} originalUrl={originalUrl} systemBreaks={systemBreaks} onReset={handleReset} />
                    </div>
                )}
            </main>

            <footer className="app-footer">
                FluteScore — Optical Music Recognition & Flute Playback
            </footer>
        </>
    )
}

export default App
