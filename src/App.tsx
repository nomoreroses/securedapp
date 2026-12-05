import { useState, useEffect } from 'react'
import { HardDrive, ShieldAlert, Loader2, AlertTriangle, ShieldCheck } from 'lucide-react'

type Disk = { id: string; name: string; size: string }

// Données fictives : mode démo dans un navigateur, aucun disque n'est touché.
const DEMO_DISKS: Disk[] = [
  { id: '/dev/disk2', name: 'External SSD', size: '1.0 TB' },
  { id: '/dev/disk3', name: 'USB Flash Drive', size: '32 GB' },
]

// Extended Window interface to include electronAPI
declare global {
  interface Window {
    electronAPI?: {
      listDisks: () => Promise<Disk[]>;
      startShredding: (diskId: string) => Promise<string>;
      onLog: (callback: (msg: string) => void) => void;
      onProgress: (callback: (progress: number) => void) => void;
      onStatus: (callback: (status: string) => void) => void;
    }
  }
}

function App() {
  const isDemo = !window.electronAPI
  const [disks, setDisks] = useState<Disk[]>(isDemo ? DEMO_DISKS : [])
  const [listError, setListError] = useState('')
  const [selectedDisk, setSelectedDisk] = useState<string>('')
  const [isShredding, setIsShredding] = useState(false)
  const [progress, setProgress] = useState(0)
  const [logs, setLogs] = useState<string[]>([])
  const [status, setStatus] = useState<'idle' | 'running' | 'success' | 'error'>('idle')
  const [statusMessage, setStatusMessage] = useState<string>('Ready')

  const refreshDisks = async () => {
    if (!window.electronAPI) return
    try {
      const list = await window.electronAPI.listDisks()
      setDisks(list)
      setSelectedDisk(current => list.some(d => d.id === current) ? current : '')
      setListError('')
    } catch (err) {
      setDisks([])
      setSelectedDisk('')
      setListError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    // Listen for progress and logs if running in Electron
    window.electronAPI?.onLog((msg) => {
      setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`])
    })
    window.electronAPI?.onProgress(setProgress)
    window.electronAPI?.onStatus(setStatusMessage)
    // Load disks on mount
    window.electronAPI?.listDisks()
      .then(setDisks)
      .catch((err: Error) => setListError(err.message))
  }, [])

  const handleStart = async () => {
    if (!selectedDisk) return
    
    // Safety check confirmation
    const confirm = window.confirm(`DANGER: You are about to irrevocably destroy ALL DATA on ${selectedDisk}. Are you absolutely sure?`);
    if (!confirm) return;

    setIsShredding(true)
    setStatus('running')
    setLogs([`[${new Date().toLocaleTimeString()}] Initiating erase on ${selectedDisk}...`])
    setProgress(0)
    setStatusMessage(isDemo ? 'Erasing (demo)...' : 'Starting...')

    try {
      if (window.electronAPI) {
        await window.electronAPI.startShredding(selectedDisk)
        setStatus('success')
        setIsShredding(false)
        setProgress(100)
        setStatusMessage('Completed')
        setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] SUCCESS: drive has been erased.`])
      } else {
        // Mock progression for browser dev
        let p = 0;
        const interval = setInterval(() => {
          p += 5;
          setProgress(p);
          setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] [DEMO] Simulating erase... ${p}%`])
          if (p >= 100) {
            clearInterval(interval);
            setStatus('success')
            setIsShredding(false)
            setStatusMessage('Completed (demo)')
            setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] SUCCESS: demo finished, no disk was touched.`])
          }
        }, 500);
      }
    } catch (err) {
      setStatus('error')
      setIsShredding(false)
      setStatusMessage('Failed')
      setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ERROR: ${err instanceof Error ? err.message : 'An error occurred'}`])
    }
  }

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-200 p-8 pt-12 flex flex-col items-center">
      
      {isDemo && (
        <div className="w-full max-w-3xl mb-6 rounded-lg border border-orange-500/40 bg-orange-500/10 px-4 py-2 text-center text-sm text-orange-300">
          Demo mode: fake drives, nothing is erased.
        </div>
      )}

      {/* Header */}
      <div className="w-full max-w-3xl mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ShieldAlert className="w-8 h-8 text-danger-500" />
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-danger-500 to-orange-500 bg-clip-text text-transparent">
            Secure Disk Eraser
          </h1>
        </div>
        <div className="text-sm text-slate-400">External drive wiping</div>
      </div>

      <div className="w-full max-w-3xl grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Left Column: Controls */}
        <div className="flex flex-col gap-6">
          <div className="glass-panel rounded-2xl p-6 shadow-xl">
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-primary-500" />
              1. Select Target Drive
            </h2>
            
            <div className="flex flex-col gap-2 mb-4">
              <select 
                className="w-full bg-slate-800 border border-slate-700 rounded-lg p-3 text-slate-200 focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-50"
                value={selectedDisk}
                onChange={(e) => setSelectedDisk(e.target.value)}
                disabled={isShredding}
              >
                <option value="">-- Select an External Drive --</option>
                {disks.map((d, i) => (
                  <option key={i} value={d.id}>{d.id} - {d.size} ({d.name})</option>
                ))}
              </select>
              <button 
                onClick={refreshDisks} 
                disabled={isShredding}
                className="bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg px-4 py-2 transition-colors disabled:opacity-50"
              >
                Refresh
              </button>
            </div>

            {listError && (
              <p className="mb-4 text-sm text-red-400">Could not list drives: {listError}</p>
            )}

            <div className="bg-slate-800/50 rounded-lg p-4 text-sm text-slate-400 border border-slate-700/50">
              <p className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-400 mt-0.5 shrink-0" />
                <span>Only external drives are shown. Ensure you have selected the correct drive. This process is <strong>IRREVERSIBLE</strong>.</span>
              </p>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6 shadow-xl flex-1 flex flex-col justify-center">
             <button
                onClick={handleStart}
                disabled={!selectedDisk || isShredding}
                className={`w-full py-4 rounded-xl font-bold text-lg transition-all shadow-lg flex items-center justify-center gap-2
                  ${!selectedDisk || isShredding 
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed' 
                    : 'bg-gradient-to-r from-danger-600 to-danger-500 hover:from-danger-500 hover:to-orange-500 text-white hover:shadow-danger-500/25'
                  }
                `}
              >
                {isShredding ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin" />
                    Erase in progress...
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-6 h-6" />
                    ERASE DRIVE NOW
                  </>
                )}
             </button>
          </div>
        </div>

        {/* Right Column: Progress & Logs */}
        <div className="glass-panel rounded-2xl p-6 shadow-xl flex flex-col gap-4">
          <h2 className="text-xl font-semibold mb-2 flex items-center gap-2">
             <ShieldCheck className="w-5 h-5 text-emerald-400" />
             2. Erase Status
          </h2>

          {/* Progress Bar */}
          <div className="w-full bg-slate-800 rounded-full h-4 mb-2 overflow-hidden border border-slate-700">
            <div 
              className={`h-full transition-all duration-500 ease-out relative overflow-hidden
                ${status === 'error' ? 'bg-danger-500' : 'bg-primary-500'}`}
              style={{ width: `${progress}%` }}
            >
               {isShredding && (
                  <div className="absolute inset-0 bg-white/20 w-full h-full animate-[shimmer_2s_infinite]" style={{
                    backgroundImage: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.3), transparent)',
                    transform: 'skewX(-20deg)'
                  }}></div>
               )}
            </div>
          </div>
          <div className="flex justify-between text-sm text-slate-400 font-mono">
            <span>{status === 'idle' ? 'Ready' : statusMessage}</span>
            <span>{progress}%</span>
          </div>

          {/* Terminal / Logs */}
          <div className="mt-4 bg-[#090e17] rounded-xl border border-slate-700/50 p-4 font-mono text-xs overflow-y-auto h-[320px] shadow-inner relative">
            {logs.length === 0 ? (
              <span className="text-slate-600">Waiting for operation to start...</span>
            ) : (
              <div className="flex flex-col gap-1">
                {logs.map((log, i) => (
                  <span key={i} className={
                    log.includes('ERROR') ? 'text-red-400' : 
                    log.includes('SUCCESS') ? 'text-emerald-400' : 
                    'text-slate-300'
                  }>{log}</span>
                ))}
                <div ref={(el) => el?.scrollIntoView({ block: 'nearest' })} />
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  )
}

export default App
