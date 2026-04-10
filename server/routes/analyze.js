const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { v4: uuidv4 } = require('uuid');
const { convertMusicXMLToMidi } = require('../utils/mxlToMidi');

const router = express.Router();

// ====== CACHE SYSTEM ======
const CACHE_FILE = path.join(__dirname, '..', 'output', '.score-cache.json');

function loadCache() {
    try {
        if (fs.existsSync(CACHE_FILE)) {
            return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
        }
    } catch (err) {
        console.error('[Cache] Failed to load cache:', err.message);
    }
    return {};
}

function saveCache(cache) {
    try {
        fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8');
    } catch (err) {
        console.error('[Cache] Failed to save cache:', err.message);
    }
}

function getFileHash(filePath) {
    const data = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(data).digest('hex');
}

function getCachedResult(hash) {
    const cache = loadCache();
    const entry = cache[hash];
    if (entry && fs.existsSync(path.join(__dirname, '..', 'output', entry.midiFilename))) {
        console.log(`[Cache] HIT for hash ${hash.substring(0, 12)}…`);
        return entry;
    }
    if (entry) {
        // MIDI file was cleaned up, remove stale entry
        delete cache[hash];
        saveCache(cache);
    }
    return null;
}

function setCachedResult(hash, midiFilename, originalUrl, name = 'Untitled Score', systemBreaks = []) {
    const cache = loadCache();
    if (!cache[hash]) {
        cache[hash] = { midiFilename, originalUrl, name, systemBreaks, cachedAt: new Date().toISOString() };
    } else {
        cache[hash].midiFilename = midiFilename;
        cache[hash].originalUrl = originalUrl;
        if (systemBreaks && systemBreaks.length > 0) cache[hash].systemBreaks = systemBreaks;
    }
    saveCache(cache);
    console.log(`[Cache] Stored hash ${hash.substring(0, 12)}… → ${midiFilename}`);
}

// GET /api/cache
router.get('/cache', (req, res) => {
    const cache = loadCache();
    const list = Object.keys(cache).map(hash => ({
        hash,
        ...cache[hash]
    })).sort((a, b) => new Date(b.cachedAt) - new Date(a.cachedAt));
    res.json({ success: true, cache: list });
});

// POST /api/cache/:hash/rename
router.post('/cache/:hash/rename', express.json(), (req, res) => {
    const { hash } = req.params;
    const { name } = req.body;
    if (!name || typeof name !== 'string') return res.status(400).json({ success: false, error: 'Name is required' });

    const cache = loadCache();
    if (cache[hash]) {
        cache[hash].name = name;
        saveCache(cache);
        res.json({ success: true, entry: cache[hash] });
    } else {
        res.status(404).json({ success: false, error: 'Cache entry not found' });
    }
});

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadDir = path.join(__dirname, '..', 'uploads');
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const id = uuidv4();
        const ext = path.extname(file.originalname);
        cb(null, `${id}${ext}`);
    }
});

const fileFilter = (req, file, cb) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'application/pdf'];
    const allowedExts = ['.png', '.jpg', '.jpeg', '.pdf'];
    const ext = path.extname(file.originalname).toLowerCase();

    if (allowedTypes.includes(file.mimetype) || allowedExts.includes(ext)) {
        cb(null, true);
    } else {
        cb(new Error('Invalid file type. Only PNG, JPG, and PDF files are accepted.'), false);
    }
};

const upload = multer({
    storage,
    fileFilter,
    limits: { fileSize: parseInt(process.env.MAX_UPLOAD_SIZE) || 10 * 1024 * 1024 }
});

// POST /api/analyze-score
router.post('/analyze-score', upload.single('score'), async (req, res) => {
    const startTime = Date.now();

    if (!req.file) {
        return res.status(400).json({
            success: false,
            error: 'No file uploaded. Please upload a PNG, JPG, or PDF file.'
        });
    }

    const audiverisPath = process.env.AUDIVERIS_PATH || process.env.AUDIVERIS_JAR;
    if (!audiverisPath) {
        cleanupFile(req.file.path);
        return res.status(500).json({
            success: false,
            error: 'Audiveris is not configured. Please set AUDIVERIS_PATH in the server .env file.'
        });
    }

    const inputFile = req.file.path;
    const outputDir = path.join(__dirname, '..', 'output');
    const jobId = path.basename(inputFile, path.extname(inputFile));

    console.log(`\n[OMR] Job ${jobId} started`);
    console.log(`[OMR] Input: ${inputFile}`);

    try {
        // Check cache first
        const fileHash = getFileHash(inputFile);
        const cached = getCachedResult(fileHash);
        const originalFilename = path.basename(inputFile);

        if (cached) {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            return res.json({
                success: true,
                midiUrl: `/output/${cached.midiFilename}`,
                originalUrl: `/uploads/${originalFilename}`,
                jobId,
                processingTime: `${elapsed}s (cached)`,
                systemBreaks: cached.systemBreaks || [],
                cached: true
            });
        }

        // Step 1: Run Audiveris to produce MusicXML
        console.log('[OMR] Running Audiveris...');
        await runAudiveris(audiverisPath, inputFile, outputDir);

        // Step 2: Find the generated .mxl file
        const mxlFile = findGeneratedFile(outputDir, jobId, ['.mxl', '.xml']);
        if (!mxlFile) {
            throw new Error('Audiveris did not generate a MusicXML file. The score may not have been recognized properly. Ensure the image contains clear printed sheet music with visible staff lines.');
        }
        console.log(`[OMR] MusicXML generated: ${mxlFile}`);

        // Step 3: Convert MusicXML to MIDI
        console.log('[OMR] Converting MusicXML to MIDI...');
        const midiFilename = `${jobId}.mid`;
        const midiPath = path.join(outputDir, midiFilename);
        const { tempo, systemBreaks } = await convertMusicXMLToMidi(mxlFile, midiPath);
        console.log(`[OMR] MIDI generated: ${midiPath} @ ${tempo} BPM`);

        // Write to log file
        const logLine = `[${new Date().toISOString()}] Job: ${jobId} | File: ${req.file.originalname} | Tempo: ${tempo} BPM | Time: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`;
        fs.appendFileSync(path.join(outputDir, 'processing_logs.txt'), logLine, 'utf8');

        // Store in cache
        setCachedResult(fileHash, midiFilename, `/uploads/${originalFilename}`, req.file.originalname, systemBreaks);

        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`[OMR] Job ${jobId} completed in ${elapsed}s\n`);

        res.json({
            success: true,
            midiUrl: `/output/${midiFilename}`,
            originalUrl: `/uploads/${originalFilename}`,
            jobId,
            processingTime: `${elapsed}s`,
            systemBreaks,
            tempo
        });

    } catch (err) {
        console.error(`[OMR] Job ${jobId} failed:`, err.message);
        cleanupFile(inputFile);

        const statusCode = err.message.includes('timeout') ? 504 : 500;
        res.status(statusCode).json({
            success: false,
            error: err.message || 'An unexpected error occurred during score analysis.'
        });
    }
});

/**
 * Run Audiveris CLI in batch mode
 * Supports both Audiveris.exe (v5.9+) and java -jar audiveris.jar
 */
function runAudiveris(audiverisPath, inputFile, outputDir) {
    return new Promise((resolve, reject) => {
        let command, args;

        if (audiverisPath.toLowerCase().endsWith('.exe')) {
            // Audiveris 5.9+ standalone exe
            command = audiverisPath;
            args = ['-batch', '-export', '-output', outputDir, inputFile];
        } else {
            // Legacy: java -jar audiveris.jar
            command = 'java';
            args = ['-jar', audiverisPath, '-batch', '-export', '-output', outputDir, inputFile];
        }

        console.log(`[OMR] Command: ${command} ${args.join(' ')}`);

        const proc = execFile(command, args, {
            timeout: 180000, // 3 minute timeout
            maxBuffer: 10 * 1024 * 1024 // 10MB output buffer
        }, (error, stdout, stderr) => {
            if (stdout) console.log('[Audiveris STDOUT]', stdout.substring(0, 1000));
            if (stderr) console.log('[Audiveris STDERR]', stderr.substring(0, 1000));

            if (error) {
                if (error.killed) {
                    reject(new Error('Audiveris processing timeout. The image may be too complex or large.'));
                } else {
                    reject(new Error(`Audiveris processing failed: ${error.message}`));
                }
                return;
            }
            resolve();
        });
    });
}

/**
 * Find a generated file matching the job ID and one of the expected extensions
 */
function findGeneratedFile(dir, jobId, extensions) {
    try {
        const files = fs.readdirSync(dir, { recursive: true });
        for (const file of files) {
            const filename = typeof file === 'string' ? file : file.toString();
            for (const ext of extensions) {
                if (filename.endsWith(ext) && filename.includes(jobId.substring(0, 8))) {
                    return path.join(dir, filename);
                }
            }
        }
        // Also check for any recently created mxl file (Audiveris may rename output)
        const allFiles = files
            .map(f => {
                const fp = path.join(dir, f.toString());
                try {
                    return { path: fp, stat: fs.statSync(fp) };
                } catch { return null; }
            })
            .filter(Boolean)
            .filter(f => extensions.some(ext => f.path.endsWith(ext)))
            .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

        return allFiles.length > 0 ? allFiles[0].path : null;
    } catch {
        return null;
    }
}

/**
 * Safely delete a file
 */
function cleanupFile(filePath) {
    try {
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (err) {
        console.error(`[Cleanup] Failed to delete ${filePath}:`, err.message);
    }
}

// POST /api/latest-scan — find and process the newest scan from the configured folder
router.post('/latest-scan', async (req, res) => {
    const startTime = Date.now();
    const scanFolder = process.env.SCAN_FOLDER;

    if (!scanFolder) {
        return res.status(500).json({
            success: false,
            error: 'Scan folder not configured. Set SCAN_FOLDER in the server .env file.'
        });
    }

    if (!fs.existsSync(scanFolder)) {
        return res.status(400).json({
            success: false,
            error: `Scan folder not found: ${scanFolder}`
        });
    }

    const audiverisPath = process.env.AUDIVERIS_PATH || process.env.AUDIVERIS_JAR;
    if (!audiverisPath) {
        return res.status(500).json({
            success: false,
            error: 'Audiveris is not configured. Please set AUDIVERIS_PATH in the server .env file.'
        });
    }

    try {
        // Find the most recently modified image/PDF in the scan folder
        const allowedExts = ['.png', '.jpg', '.jpeg', '.pdf'];
        const files = fs.readdirSync(scanFolder)
            .map(name => {
                const fullPath = path.join(scanFolder, name);
                try {
                    const stat = fs.statSync(fullPath);
                    return { name, fullPath, stat };
                } catch { return null; }
            })
            .filter(f => f && f.stat.isFile() && allowedExts.includes(path.extname(f.name).toLowerCase()))
            .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

        if (files.length === 0) {
            return res.status(404).json({
                success: false,
                error: 'No image or PDF files found in the scan folder.'
            });
        }

        const latestFile = files[0];
        console.log(`\n[LatestScan] Found: ${latestFile.name} (modified ${new Date(latestFile.stat.mtimeMs).toLocaleString()})`);

        // Copy to uploads directory with a unique name
        const jobId = uuidv4();
        const ext = path.extname(latestFile.name);
        const uploadedPath = path.join(__dirname, '..', 'uploads', `${jobId}${ext}`);
        fs.copyFileSync(latestFile.fullPath, uploadedPath);

        const outputDir = path.join(__dirname, '..', 'output');

        console.log(`[LatestScan] Job ${jobId} started`);
        console.log(`[LatestScan] Input: ${uploadedPath}`);

        // Check cache first
        const fileHash = getFileHash(uploadedPath);
        const cached = getCachedResult(fileHash);
        const originalFilename = path.basename(uploadedPath);

        if (cached) {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            return res.json({
                success: true,
                midiUrl: `/output/${cached.midiFilename}`,
                originalUrl: `/uploads/${originalFilename}`,
                jobId,
                processingTime: `${elapsed}s (cached)`,
                sourceFile: latestFile.name,
                systemBreaks: cached.systemBreaks || [],
                cached: true
            });
        }

        // Step 1: Run Audiveris
        await runAudiveris(audiverisPath, uploadedPath, outputDir);

        // Step 2: Find MusicXML
        const mxlFile = findGeneratedFile(outputDir, jobId, ['.mxl', '.xml']);
        if (!mxlFile) {
            throw new Error('Audiveris did not generate a MusicXML file. The scan may not contain clear printed sheet music.');
        }

        // Step 3: Convert to MIDI
        const midiFilename = `${jobId}.mid`;
        const midiPath = path.join(outputDir, midiFilename);
        const { tempo, systemBreaks } = await convertMusicXMLToMidi(mxlFile, midiPath);

        // Write to log file
        const logLine = `[${new Date().toISOString()}] Job: ${jobId} | File:(Latest Scan) ${latestFile.name} | Tempo: ${tempo} BPM | Time: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`;
        fs.appendFileSync(path.join(outputDir, 'processing_logs.txt'), logLine, 'utf8');

        // Store in cache
        setCachedResult(fileHash, midiFilename, `/uploads/${originalFilename}`, latestFile.name, systemBreaks);

        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`[LatestScan] Job ${jobId} completed in ${elapsed}s\n`);

        res.json({
            success: true,
            midiUrl: `/output/${midiFilename}`,
            originalUrl: `/uploads/${originalFilename}`,
            jobId,
            processingTime: `${elapsed}s`,
            sourceFile: latestFile.name,
            systemBreaks,
            tempo
        });

    } catch (err) {
        console.error('[LatestScan] Failed:', err.message);
        const statusCode = err.message.includes('timeout') ? 504 : 500;
        res.status(statusCode).json({
            success: false,
            error: err.message || 'An unexpected error occurred while processing the latest scan.'
        });
    }
});

// Handle multer errors
router.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({
                success: false,
                error: 'File too large. Maximum size is 10MB.'
            });
        }
        return res.status(400).json({ success: false, error: err.message });
    }
    if (err) {
        return res.status(400).json({ success: false, error: err.message });
    }
    next();
});

module.exports = router;
