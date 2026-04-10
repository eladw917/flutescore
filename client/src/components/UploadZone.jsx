import { useRef, useCallback, useState, useEffect } from 'react'

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'application/pdf']
const MAX_SIZE = 10 * 1024 * 1024 // 10MB
const API_URL = '' // Uses Vite proxy

export default function UploadZone({ file, onFileSelect, onUpload, onReset, onLatestScan, onCachedSelect }) {
    const inputRef = useRef(null)
    const zoneRef = useRef(null)

    const [cachedFiles, setCachedFiles] = useState([])
    const [editingHash, setEditingHash] = useState(null)
    const [editName, setEditName] = useState('')

    useEffect(() => {
        fetch(`${API_URL}/api/cache`)
            .then(res => res.json())
            .then(data => {
                if (data.success && data.cache) {
                    setCachedFiles(data.cache)
                }
            })
            .catch(err => console.error("Failed to load cache:", err))
    }, [])

    const handleRenameSubmit = useCallback(async (hash) => {
        if (!editName.trim()) {
            setEditingHash(null)
            return
        }
        try {
            const res = await fetch(`${API_URL}/api/cache/${hash}/rename`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: editName })
            })
            const data = await res.json()
            if (data.success) {
                setCachedFiles(prev => prev.map(c => c.hash === hash ? { ...c, name: editName } : c))
            }
        } catch (err) {
            console.error("Rename failed", err)
        }
        setEditingHash(null)
    }, [editName])

    const validateFile = useCallback((f) => {
        const ext = f.name.toLowerCase().split('.').pop()
        const validExts = ['png', 'jpg', 'jpeg', 'pdf']

        if (!ACCEPTED_TYPES.includes(f.type) && !validExts.includes(ext)) {
            alert('Invalid file type. Please upload a PNG, JPG, or PDF file.')
            return false
        }
        if (f.size > MAX_SIZE) {
            alert('File too large. Maximum size is 10MB.')
            return false
        }
        return true
    }, [])

    const handleChange = useCallback((e) => {
        const f = e.target.files?.[0]
        if (f && validateFile(f)) {
            onFileSelect(f)
        }
    }, [onFileSelect, validateFile])

    const handleDrop = useCallback((e) => {
        e.preventDefault()
        e.stopPropagation()
        zoneRef.current?.classList.remove('upload-zone--active')

        const f = e.dataTransfer.files?.[0]
        if (f && validateFile(f)) {
            onFileSelect(f)
        }
    }, [onFileSelect, validateFile])

    const handleDragOver = useCallback((e) => {
        e.preventDefault()
        e.stopPropagation()
        zoneRef.current?.classList.add('upload-zone--active')
    }, [])

    const handleDragLeave = useCallback((e) => {
        e.preventDefault()
        e.stopPropagation()
        zoneRef.current?.classList.remove('upload-zone--active')
    }, [])

    const formatSize = (bytes) => {
        if (bytes < 1024) return `${bytes} B`
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    }

    return (
        <>
            <div
                ref={zoneRef}
                className="upload-zone"
                onClick={() => !file && inputRef.current?.click()}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
            >
                <input
                    ref={inputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.pdf"
                    onChange={handleChange}
                    style={{ display: 'none' }}
                />

                {!file ? (
                    <>
                        <span className="upload-zone__icon">📄</span>
                        <p className="upload-zone__text">
                            Drag & drop your sheet music here or <strong>browse files</strong>
                        </p>
                        <p className="upload-zone__hint">
                            Supports PNG, JPG, PDF • Max 10MB • Printed sheet music only
                        </p>
                    </>
                ) : (
                    <>
                        <span className="upload-zone__icon">🎼</span>
                        <p className="upload-zone__text">
                            Ready to analyze
                        </p>
                        <div className="upload-zone__file-info">
                            📎 {file.name} ({formatSize(file.size)})
                        </div>
                        <div className="upload-zone__actions">
                            <button
                                className="btn btn--primary"
                                onClick={(e) => { e.stopPropagation(); onUpload() }}
                            >
                                🎵 Analyze Score
                            </button>
                            <button
                                className="btn btn--secondary"
                                onClick={(e) => { e.stopPropagation(); onReset() }}
                            >
                                ✕ Clear
                            </button>
                        </div>
                    </>
                )}
            </div>

            {!file && (
                <div className="upload-zone__divider">
                    <span>or</span>
                </div>
            )}

            {!file && (
                <button
                    className="btn btn--latest-scan"
                    onClick={onLatestScan}
                    title="Process the most recently scanned document"
                >
                    📷 Latest Scan
                </button>
            )}

            {!file && cachedFiles.length > 0 && (
                <div className="upload-zone__cache">
                    <h3 className="upload-zone__cache-title" style={{ marginTop: '32px', color: '#1e293b', fontSize: '1rem' }}>Recent Scores</h3>
                    <ul className="upload-zone__cache-list" style={{ listStyle: 'none', padding: 0, marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {cachedFiles.map(c => (
                            <li key={c.hash} className="glass-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', cursor: 'pointer' }}>
                                {editingHash === c.hash ? (
                                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flex: 1 }}>
                                        <input
                                            type="text"
                                            value={editName}
                                            onChange={e => setEditName(e.target.value)}
                                            onKeyDown={e => e.key === 'Enter' && handleRenameSubmit(c.hash)}
                                            autoFocus
                                            style={{ flex: 1, padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' }}
                                        />
                                        <button className="btn--icon" onClick={() => handleRenameSubmit(c.hash)}>💾</button>
                                        <button className="btn--icon" onClick={() => setEditingHash(null)}>✕</button>
                                    </div>
                                ) : (
                                    <>
                                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flex: 1 }} onClick={() => onCachedSelect(c)}>
                                            <span>🎵</span>
                                            <span style={{ fontWeight: 500, color: '#334155' }}>{c.name}</span>
                                        </div>
                                        <button
                                            className="btn--icon"
                                            onClick={(e) => {
                                                e.stopPropagation()
                                                setEditingHash(c.hash)
                                                setEditName(c.name)
                                            }}
                                            title="Rename score"
                                        >🖊️</button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </>
    )
}
