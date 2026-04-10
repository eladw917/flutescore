# FluteScore 🎵

**Scan Sheet Music and Play It as Flute**

Upload a scanned image of printed sheet music → Audiveris performs Optical Music Recognition (OMR) → MIDI is generated → Plays back as a flute.

---

## ✨ Features

- **Drag & drop upload** — PNG, JPG, PDF (max 10MB)
- **Audiveris OMR** — Automatic score recognition via Audiveris CLI
- **Flute playback** — Real flute sound via SoundFont samples
- **Playback controls** — Play, Pause, Stop
- **Tempo slider** — 50% to 150% speed adjustment in real time
- **MIDI download** — Save the generated MIDI file
- **Audio visualizer** — Animated bars during playback
- **Dark premium UI** — Glassmorphism design with gradient accents

---

## 🛠 System Requirements

| Requirement  | Version     |
|-------------|-------------|
| **Node.js** | 18+         |
| **Java**    | 11+         |
| **Audiveris** | 5.x       |

---

## 🚀 Setup Instructions

### 1. Install Dependencies

```bash
# Install Node.js (https://nodejs.org)
# Install Java 11+ (https://adoptium.net)
# Install Audiveris (https://github.com/Audiveris/audiveris)
```

### 2. Configure Audiveris Path

Edit `server/.env` and set the path to your Audiveris JAR file:

```env
AUDIVERIS_JAR=C:/path/to/audiveris/build/libs/audiveris.jar
```

### 3. Install Project Dependencies

```bash
# From the project root
cd server && npm install
cd ../client && npm install
```

### 4. Run the Application

**Terminal 1 — Backend:**
```bash
cd server
node app.js
```

**Terminal 2 — Frontend:**
```bash
cd client
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## 📂 Project Structure

```
Flute Player/
├── server/
│   ├── app.js              # Express server
│   ├── routes/
│   │   └── analyze.js      # POST /api/analyze-score
│   ├── utils/
│   │   └── mxlToMidi.js    # MusicXML → MIDI converter
│   ├── uploads/             # Temporary uploaded files
│   ├── output/              # Generated MIDI files
│   └── .env                 # Audiveris JAR path config
├── client/
│   ├── src/
│   │   ├── App.jsx          # Main application
│   │   ├── main.jsx         # Entry point
│   │   ├── index.css        # Design system
│   │   └── components/
│   │       ├── UploadZone.jsx    # Drag & drop upload
│   │       ├── MidiPlayer.jsx    # Flute playback + controls
│   │       └── StatusMessage.jsx # Status alerts
│   ├── vite.config.js       # Vite + React config
│   └── index.html
└── README.md
```

---

## 🔌 API

### `POST /api/analyze-score`

Upload sheet music for analysis.

**Request:** `multipart/form-data` with field `score` (PNG/JPG/PDF)

**Response:**
```json
{
  "success": true,
  "midiUrl": "/output/abc123.mid",
  "jobId": "abc123",
  "processingTime": "5.2s"
}
```

### `GET /api/health`

Health check endpoint.

---

## 🎵 How It Works

1. User uploads a sheet music image
2. Backend saves to `/uploads` and calls Audiveris CLI
3. Audiveris generates MusicXML (.mxl) via OMR
4. Backend converts MusicXML → MIDI with flute instrument (GM Program 73)
5. Frontend loads MIDI, initializes flute SoundFont samples
6. User plays back the score with full controls

---

## 🔮 Future Features

- [ ] MusicXML score preview rendering
- [ ] Multi-instrument selector
- [ ] Multi-page score support
- [ ] Sheet music annotation overlay

---

## 📝 License

MIT
