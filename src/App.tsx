import React, { useState, useEffect, useRef } from 'react';
import { 
  Shield, 
  Percent, 
  Gauge, 
  Activity, 
  Zap, 
  Droplet, 
  Volume2, 
  AlertTriangle, 
  Thermometer, 
  RefreshCw, 
  Play, 
  Pause, 
  Sliders, 
  HelpCircle, 
  Sparkles, 
  Info,
  Waves,
  EyeOff,
  FlameKindling
} from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { motion, AnimatePresence } from 'motion/react';
import { PropulsionSensors, ControlState, TelemetryPoint } from './types';

// Constants for Stealth & Physical laws
const BUBBLE_THRESHOLD_VOLTS = 4.5; // Soluble threshold above which micro bubbles (H2/Cl2) form in saltwater
const MAX_MAGNETIC_RAMP_RATE = 0.2; // Tesla per second limit for low magnetic signature
const CHANNEL_CROSS_SECTION = 0.02; // Square meters (thruster channel area)
const COIL_LENGTH = 0.5; // Meters

export default function App() {
  // Simulator active state
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  
  // Environment Input Settings
  const [salinity, setSalinity] = useState<number>(35.0); // PSU (0 - 45)
  const [temperature, setTemperature] = useState<number>(15.0); // °C (0 - 40)
  
  // Target Request
  const [targetThrust, setTargetThrust] = useState<number>(25.0); // Newtons

  // Control and physical variables
  const [controlState, setControlState] = useState<ControlState>({
    targetThrust: 25.0,
    actualThrust: 0,
    magneticOutput: 0.0,
    electrodeVoltage: 0.0,
    electrodeCurrent: 0.0,
    dynamicCompensation: true,
    emconMode: 'silent',
    madRisk: 'LOW',
    acousticRisk: 'NOMINAL',
    isQuenched: false,
    bubbleCount: 0,
  });

  // Logs stream
  const [logs, setLogs] = useState<{ id: string; time: string; msg: string; type: 'info' | 'warn' | 'success' | 'alert' }[]>([
    { id: '1', time: '18:47:39', msg: 'Submersible MHD Propulsion System Initialized.', type: 'info' },
    { id: '2', time: '18:47:40', msg: 'Superconducting cryo-magnets at 4.2K stable operation.', type: 'success' },
    { id: '3', time: '18:47:42', msg: 'Adaptive salinity sensor calibrating water electrical conductivity...', type: 'info' }
  ]);

  // Telemetry chart history
  const [telemetry, setTelemetry] = useState<TelemetryPoint[]>([]);
  const telemetryCounterRef = useRef<number>(0);
  
  // Explanatory Modal OR Quick Explainer toggles
  const [activeTab, setActiveTab] = useState<'control' | 'theory' | 'diagnostics'>('control');
  const [showCompensationHint, setShowCompensationHint] = useState<boolean>(true);

  // Helper: Append log
  const addLog = (msg: string, type: 'info' | 'warn' | 'success' | 'alert') => {
    const timestamp = new Date().toTimeString().split(' ')[0];
    setLogs(prev => [
      { id: Date.now().toString() + Math.random().toString(), time: timestamp, msg, type },
      ...prev.slice(0, 49) // Keep last 50 logs
    ]);
  };

  // Water conductivity calculation: standard UNESCO seawater conductivity estimation
  // Salinity & Temperature increases conductivity of seawater
  // At 35 PSU and 15C, seawater conductivity is roughly 4.3 S/m.
  const calculateConductivity = (sal: number, temp: number): number => {
    const r = sal / 35.0;
    const conductAt15_35 = 4.29; // Siemens per meter
    // Temp coefficient approx 2% per degree C
    const tempFactor = 1 + 0.02 * (temp - 15.0);
    return Number((r * conductAt15_35 * tempFactor).toFixed(3));
  };

  // Trigger manual magnetic quench (Emergency shutdown)
  const handleQuench = () => {
    setControlState(prev => {
      const alreadyQuenched = prev.emconMode === 'quenched';
      const nextMode = alreadyQuenched ? 'silent' : 'quenched';
      
      if (!alreadyQuenched) {
        addLog('☢ EMERGENCY DETECTED: Triggering fast magnetic quench bypass safeguard!', 'alert');
        addLog('Superconductor temperature rising. Safe energy bypass routing enabled. Magnetic signature dropping instantly.', 'warn');
        return {
          ...prev,
          emconMode: 'quenched',
          isQuenched: true,
          targetThrust: 0,
          magneticOutput: 0.0,
          electrodeVoltage: 0.0,
          electrodeCurrent: 0.0,
          actualThrust: 0,
          bubbleCount: 0,
          madRisk: 'LOW',
          acousticRisk: 'NOMINAL'
        };
      } else {
        addLog('Emergency Quench Reset. Commencing slow cryo-cooler power recharge cycle.', 'success');
        return {
          ...prev,
          emconMode: 'silent',
          isQuenched: false,
        };
      }
    });
    if (controlState.emconMode !== 'quenched') {
      setTargetThrust(0);
    }
  };

  // Main simulation tick hook
  useEffect(() => {
    if (!isPlaying) return;

    const interval = setInterval(() => {
      // Calculate current fluid parameters
      const conductivity = calculateConductivity(salinity, temperature);

      setControlState(prev => {
        if (prev.emconMode === 'quenched') {
          // If in quench mode, force zero variables
          const newPoint: TelemetryPoint = {
            time: telemetryCounterRef.current++,
            targetThrust: 0,
            actualThrust: 0,
            voltage: 0,
            magneticField: 0,
            acousticNoise: -80, // silent ambient
            madRiskIndex: 2
          };
          setTelemetry(t => [...t.slice(-30), newPoint]);
          return prev;
        }

        // --- MATH RECONCILIATION FOR REALTIME ADAPTIVE DYNAMIC COMPENSATOR ---
        // Seawater acts as an electrical load: R = L / (A * conductivity)
        // With thurster channel dimensions Cockrell-MHD-Formula:
        // Area (A) = 0.02 m^2, Length (L) = 0.5 m as fixed channel size
        const waterResistance = COIL_LENGTH / (CHANNEL_CROSS_SECTION * conductivity); 

        // Current Propulsion Target
        const currentTarget = targetThrust;

        // Force relationship: F_mhd = B * I * L
        // Current I = V / R. Thus F = B * (V / R) * L
        // Let's optimize magnetic flux B and voltage V to deliver safe silent thrust.
        // Rule 1: We want B to be reasonably high, but sudden spikes in B create MAD field anomalies.
        // Rule 2: Voltage V above BUBBLE_THRESHOLD_VOLTS (4.5V) causes bad acoustic microbubble fizzing.
        
        // Idealized magnetic output requested: target B = sqrt(thrust * 0.05) capped at 4.0T
        let idealB = Math.sqrt(currentTarget * 0.06);
        if (idealB > 4.0) idealB = 4.0;

        // Dynamic salinity compensator adjustment:
        // Standard water conductivity is 4.3 S/m. If salinity is low (coastal/freshwater delta),
        // conductivity is severely reduced. We must scale up the electrode voltage or boost
        // magnetic flux field smoothly to maintain thrust without crossing the acoustic bubble threshold limit!
        let idealV = (currentTarget * waterResistance) / (Math.max(idealB, 0.1) * COIL_LENGTH);

        // Limit rate of change of magnetic field to check MAD evasion (0.2 Tesla per second max ramp)
        // Since we tick every 500ms, the max step should be 0.1 Tesla.
        const prevB = prev.magneticOutput;
        const maxStep = MAX_MAGNETIC_RAMP_RATE * 0.5; // 500ms elapsed
        let finalB = prevB;
        const bDelta = idealB - prevB;

        let madWarningLogged = false;
        if (Math.abs(bDelta) > maxStep) {
          if (bDelta > 0) {
            finalB = prevB + maxStep;
          } else {
            finalB = prevB - maxStep;
          }
          madWarningLogged = true;
        } else {
          finalB = idealB;
        }

        // Apply voltage cap based on Bubble Threshold (Acoustic Silence mode constraint)
        let finalV = idealV;
        let acousticBubbleCritical = false;

        if (prev.emconMode === 'silent' && finalV > BUBBLE_THRESHOLD_VOLTS) {
          // Silent Mode strictly enforces acoustic silence - Caps Voltage at 4.5V
          finalV = BUBBLE_THRESHOLD_VOLTS;
          // Recalculate B to try to make up for loss of force, but respect MAD ramping
          const missingBThrustIdeal = (currentTarget * waterResistance) / (finalV * COIL_LENGTH);
          const compIdealB = Math.min(4.0, missingBThrustIdeal);
          
          // Re-ramp
          const compBDelta = compIdealB - prevB;
          if (Math.abs(compBDelta) > maxStep) {
            finalB = prevB + (compBDelta > 0 ? maxStep : -maxStep);
          } else {
            finalB = compIdealB;
          }
        } else if (finalV > BUBBLE_THRESHOLD_VOLTS) {
          // If in 'transit' or 'dash', we can go above bubble threshold, but triggers risk/bubbles warnings
          acousticBubbleCritical = true;
        }

        // Calculate actual Current flowing: I = V / R
        const finalCurrent = finalV / waterResistance;

        // Calculate actual force generated: F = B * I * L
        const calculatedThrust = finalB * finalCurrent * COIL_LENGTH;

        // Compute Bubble density (only occurs if Voltage exceeds 4.5V)
        let bubbles = 0;
        if (finalV > BUBBLE_THRESHOLD_VOLTS) {
          // Scaling bubble density with extreme voltage excess
          bubbles = Math.round((finalV - BUBBLE_THRESHOLD_VOLTS) * 15);
        }

        // Status determinations
        const madRisk = finalB > 2.8 ? 'HIGH' : finalB > 1.5 ? 'MEDIUM' : 'LOW';
        const acousticRisk = bubbles > 30 ? 'CRITICAL' : bubbles > 0 ? 'ELEVATED' : 'NOMINAL';

        // Acoustic noise signature calculation
        // Background ocean floor is -50dB. Hydromechanical turbulence + bubble noise increases it.
        const turbulenceNoise = calculatedThrust * 0.15; // 0 to 22.5 dB
        const bubbleNoise = bubbles * 0.8; // 0 to 80 dB
        const measuredNoiseFloor = -60 + turbulenceNoise + bubbleNoise;

        // MAD field anomaly Index (proportional to high-speed dynamic B spikes and total B)
        const currentMadIndex = (finalB * 20) + (madWarningLogged ? 15 : 0);

        // Logging events to help the user interface feel alive with true science
        if (madWarningLogged && Math.random() > 0.6) {
          addLog(`[MAD PREVENTION] Dampening super-coil flux transient to avoid magnetic anomaly detection. Current Field: ${finalB.toFixed(2)} T`, 'info');
        }

        if (finalV > BUBBLE_THRESHOLD_VOLTS && prev.emconMode === 'silent') {
          addLog(`[EMCON CONSTRAINT] Voltage capped at ${BUBBLE_THRESHOLD_VOLTS}V to mitigate hydrogen micro-bubble acoustic signature. Thrust slightly throttled.`, 'warn');
        } else if (finalV > BUBBLE_THRESHOLD_VOLTS && Math.random() > 0.7) {
          addLog(`[EMCON DETECTED] Electrolysis action creating H₂ and Cl₂ acoustic bubbles! Decibel level elevated to ${measuredNoiseFloor.toFixed(1)} dB.`, 'warn');
        }

        // Append to telemetry array
        const newPoint: TelemetryPoint = {
          time: telemetryCounterRef.current++,
          targetThrust: currentTarget,
          actualThrust: calculatedThrust,
          voltage: finalV,
          magneticField: finalB,
          acousticNoise: measuredNoiseFloor,
          madRiskIndex: Math.min(100, Math.max(0, currentMadIndex))
        };

        setTelemetry(t => {
          const updated = [...t, newPoint];
          return updated.slice(-35); // Keep the last 30 intervals smoothly
        });

        return {
          ...prev,
          actualThrust: calculatedThrust,
          magneticOutput: finalB,
          electrodeVoltage: finalV,
          electrodeCurrent: finalCurrent,
          bubbleCount: bubbles,
          madRisk,
          acousticRisk
        };
      });

    }, 500);

    return () => clearInterval(interval);
  }, [isPlaying, salinity, temperature, targetThrust, controlState.emconMode]);

  // Adjust EMCON operational mode profiles
  const setEmconMode = (mode: 'silent' | 'transit' | 'dash') => {
    setControlState(prev => {
      addLog(`MHD State shifting to ${mode.toUpperCase()} profile mode. Limits and compensators adjusted.`, 'info');
      // Adjust target thrust based on mode bounds to support intuitive UI response
      if (mode === 'silent' && targetThrust > 40.0) {
        setTargetThrust(30.0);
        addLog('Thrust target adjusted down to 30N for Silent emission compliance.', 'warn');
      } else if (mode === 'dash' && targetThrust < 80.0) {
        setTargetThrust(100.0);
        addLog('Thrust targeted up to 100N for Combat Dash performance profile.', 'success');
      }
      return {
        ...prev,
        emconMode: mode,
        isQuenched: false
      };
    });
  };

  // Preset Ocean environments
  const applyPresetEnvironment = (type: 'arctic' | 'tropical' | 'deepsea' | 'estuary') => {
    switch (type) {
      case 'arctic':
        setSalinity(34.0);
        setTemperature(-1.5);
        addLog('Environmental profile set: Cold Arctic waters. High relative electrical resistance detected.', 'info');
        break;
      case 'tropical':
        setSalinity(36.5);
        setTemperature(28.0);
        addLog('Environmental profile set: Warm tropical salinity. Optimal electrolyte density with high natural conductivity.', 'success');
        break;
      case 'deepsea':
        setSalinity(34.8);
        setTemperature(2.0);
        addLog('Environmental profile set: Deep Abyss trench. Highly stable saline mineral state.', 'info');
        break;
      case 'estuary':
        setSalinity(12.0); // low salinity brackish water
        setTemperature(18.0);
        addLog('Environmental profile set: Brackish coastal estuary river outflow. Low ion concentration requires active adaptive dynamic compensation!', 'warn');
        break;
    }
  };

  // Live conductivity calculation for telemetry preview box
  const currentConductivity = calculateConductivity(salinity, temperature);
  const waterResistance = COIL_LENGTH / (CHANNEL_CROSS_SECTION * currentConductivity);

  return (
    <div className="min-h-screen bg-[#050608] text-[#e0e2e5] flex flex-col font-sans antialiased selection:bg-blue-500 selection:text-slate-950 select-none relative">
      
      {/* Immersive Dot Grid Background Overlay */}
      <div className="absolute inset-0 pointer-events-none opacity-10" style={{ backgroundImage: 'radial-gradient(#1e3a8a 1px, transparent 1px)', backgroundSize: '24px 24px' }}></div>
      
      {/* Dynamic Glow Accents */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-blue-500/5 rounded-full filter blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-1/4 w-96 h-96 bg-emerald-500/5 rounded-full filter blur-3xl pointer-events-none" />

      {/* Header section with telemetry bar status */}
      <header className="h-16 border-b border-[#1e293b] flex items-center justify-between px-8 bg-[#080a0f] z-10 sticky top-0 backdrop-blur-md">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-4">
          
          <div className="flex items-center gap-4">
            <div className="w-3 h-3 bg-emerald-500 rounded-full animate-pulse shadow-[0_0_8px_#10b981]"></div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xs font-bold tracking-[0.2em] text-blue-400 uppercase">
                  MHD Propulsion Core
                </h1>
                <span className="text-[10px] bg-blue-950/40 border border-blue-900/40 text-blue-400 font-mono px-2 py-0.5 rounded font-black tracking-wider uppercase">
                  v2.8-Realtime
                </span>
              </div>
              <p className="text-[10px] text-slate-500 font-mono">FW-VER: 4.8.2-STEALTH</p>
            </div>
          </div>

          {/* Quick status counters (Immersive UI style) */}
          <div className="flex gap-8 text-[10px] tracking-widest uppercase font-mono">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-slate-500">Signature Mode</span>
              {controlState.emconMode === 'quenched' ? (
                <span className="text-rose-400 font-bold">QUENCHED</span>
              ) : controlState.emconMode === 'silent' ? (
                <span className="text-emerald-400 font-bold">Ultra-Silent</span>
              ) : controlState.emconMode === 'transit' ? (
                <span className="text-cyan-400 font-bold">Transit Cruise</span>
              ) : (
                <span className="text-amber-400 font-bold">Combat Sprint</span>
              )}
            </div>

            <div className="hidden sm:flex flex-col items-end">
              <span className="text-slate-500">MAD Risk Rating</span>
              <span className={`${controlState.madRisk === 'HIGH' ? 'text-rose-500' : 'text-blue-400'} font-bold`}>
                {controlState.madRisk}
              </span>
            </div>

            <div className="flex flex-col items-end">
              <span className="text-slate-500">Super Coils</span>
              <span className={`${controlState.emconMode === 'quenched' ? 'text-rose-500' : 'text-emerald-400'} font-bold`}>
                {controlState.emconMode === 'quenched' ? 'QUENCHED' : 'INTACT'}
              </span>
            </div>
          </div>

        </div>
      </header>

      {/* Main Container Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 z-10">
        
        {/* Navigation / Tab bar for view swapping */}
        <div className="lg:col-span-12 flex border-b border-[#1e293b] pb-2 justify-between items-center gap-4">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab('control')}
              className={`px-4 py-2 text-xs font-mono font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'control' 
                  ? 'bg-[#0c0f17]/90 text-blue-400 border border-[#1e293b] shadow-sm' 
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="h-3.5 w-3.5 text-blue-500" />
              MHD CONTROL ROOM
            </button>
            <button
              onClick={() => setActiveTab('theory')}
              className={`px-4 py-2 text-xs font-mono font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'theory' 
                  ? 'bg-[#0c0f17]/90 text-blue-400 border border-[#1e293b] shadow-sm' 
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5 text-blue-500" />
              PHYSICAL PHYSICS LAB
            </button>
            <button
              onClick={() => setActiveTab('diagnostics')}
              className={`px-4 py-2 text-xs font-mono font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'diagnostics' 
                  ? 'bg-[#0c0f17]/90 text-blue-400 border border-[#1e293b] shadow-sm' 
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Activity className="h-3.5 w-3.5 text-blue-500" />
              DIAGNOSTIC SCOPE
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs font-mono text-slate-450">
            <span className="flex items-center gap-1.5 text-[10px] bg-blue-950/45 text-blue-300 px-3 py-1 rounded border border-[#1e293b]">
              <Info className="h-3.5 w-3.5 text-blue-450 shrink-0" />
              Lorentz force thrust relies strictly on environmental seawater electrolytes.
            </span>
          </div>
        </div>

        {/* tab panes */}
        {activeTab === 'control' && (
          <>
            {/* Left Column: Environmental Inputs & PID Target Thruster Parameters (4 Grid Cols) */}
            <section className="lg:col-span-5 flex flex-col gap-6">
              
              {/* Profile Config Card */}
              <div className="bg-[#0c0f17]/90 backdrop-blur-md rounded-xl border border-[#1e293b] p-5 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 rounded-full filter blur-xl"></div>
                
                <h2 className="text-sm font-mono uppercase text-blue-400 tracking-wider flex items-center gap-2 mb-4">
                  <Droplet className="h-4.5 w-4.5 text-blue-400" /> Environment Electrolyte Matrix
                </h2>
                
                {/* Preset Fast Actions */}
                <span className="text-slate-400 text-xs block mb-2 font-medium font-mono">Quick Ocean Environment Presets:</span>
                <div className="grid grid-cols-2 gap-2 mb-5">
                  <button 
                    onClick={() => applyPresetEnvironment('arctic')}
                    className="p-2 text-left bg-blue-950/20 hover:bg-blue-900/15 text-slate-300 rounded-lg text-xs font-mono transition-colors border border-[#1e293b] flex flex-col cursor-pointer"
                  >
                    <span className="text-blue-400 font-semibold text-[11px]">❄ Arctic Shelf</span>
                    <span className="text-[10px] text-slate-500">-1.5°C | 34.0 PSU</span>
                  </button>
                  <button 
                    onClick={() => applyPresetEnvironment('tropical')}
                    className="p-2 text-left bg-blue-950/20 hover:bg-blue-900/15 text-slate-300 rounded-lg text-xs font-mono transition-colors border border-[#1e293b] flex flex-col cursor-pointer"
                  >
                    <span className="text-amber-400 font-semibold text-[11px]">☀ Tropical Sea</span>
                    <span className="text-[10px] text-slate-500">28°C | 36.5 PSU</span>
                  </button>
                  <button 
                    onClick={() => applyPresetEnvironment('deepsea')}
                    className="p-2 text-left bg-blue-950/20 hover:bg-blue-900/15 text-slate-300 rounded-lg text-xs font-mono transition-colors border border-[#1e293b] flex flex-col cursor-pointer"
                  >
                    <span className="text-violet-400 font-semibold text-[11px]">↓ Mariana Abyss</span>
                    <span className="text-[10px] text-slate-500">2°C | 34.8 PSU</span>
                  </button>
                  <button 
                    onClick={() => applyPresetEnvironment('estuary')}
                    className="p-2 text-left bg-blue-950/20 hover:bg-blue-900/15 text-slate-300 rounded-lg text-xs font-mono transition-colors border border-[#1e293b] flex flex-col cursor-pointer"
                  >
                    <span className="text-emerald-400 font-semibold text-[11px]">⇆ Brackish Estuary</span>
                    <span className="text-[10px] text-slate-500">18°C | 12.0 PSU</span>
                  </button>
                </div>

                {/* Range Sliders for Custom Electrolyte Tuning */}
                <div className="space-y-4 font-mono">
                  <div>
                    <div className="flex justify-between items-center text-xs mb-1 font-mono">
                      <span className="text-slate-300 flex items-center gap-1">
                        Seawater Salinity:
                      </span>
                      <span className="text-blue-300 font-bold">{salinity.toFixed(1)} PSU</span>
                    </div>
                    <input 
                      type="range"
                      min="5"
                      max="45"
                      step="0.5"
                      value={salinity}
                      onChange={(e) => setSalinity(parseFloat(e.target.value))}
                      className="w-full accent-blue-400 cursor-pointer h-1.5 bg-[#080a0f] rounded-lg appearance-none"
                    />
                    <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                      <span>Low (Estuary outlets)</span>
                      <span>High (Hypersaline waters)</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center text-xs mb-1 font-mono">
                      <span className="text-slate-300 flex items-center gap-1">
                        Ambient Water Temp:
                      </span>
                      <span className="text-blue-400 font-bold">{temperature.toFixed(1)} °C</span>
                    </div>
                    <input 
                      type="range"
                      min="-2"
                      max="40"
                      step="0.5"
                      value={temperature}
                      onChange={(e) => setTemperature(parseFloat(e.target.value))}
                      className="w-full accent-blue-400 cursor-pointer h-1.5 bg-[#080a0f] rounded-lg appearance-none"
                    />
                    <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                      <span>Polar -2°C</span>
                      <span>Tropical 40°C</span>
                    </div>
                  </div>
                </div>

                {/* Computed electrolyte characteristics panel */}
                <div className="mt-5 p-3.5 bg-[#050608]/90 rounded-lg border border-[#1e293b] font-mono">
                  <div className="text-[10px] text-slate-550 uppercase tracking-widest mb-2 font-bold text-center border-b border-[#1e293b] pb-2 font-black">
                    Live Water Impedance Profiler
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-slate-500 text-[10px]">CONDUCTIVITY:</div>
                      <div className="text-slate-200 font-bold">{currentConductivity} S/m</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px]">WATER RESISTANCE R:</div>
                      <div className="text-slate-200 font-bold">{waterResistance.toFixed(3)} Ω</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px]">ION MOVEMENT FACTOR:</div>
                      <div className="text-emerald-400 font-bold">{(currentConductivity * 0.23).toFixed(3)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 text-[10px]">FLUID BOUNDARY:</div>
                      <div className="text-slate-200">0.02 m² cross</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* PID / Target Thrust Command Card */}
              <div className="bg-[#0c0f17]/90 backdrop-blur-md rounded-xl border border-[#1e293b] p-5 shadow-2xl relative overflow-hidden font-mono">
                <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 rounded-full filter blur-xl"></div>
                
                <div className="flex justify-between items-center mb-4">
                  <h2 className="text-sm font-semibold uppercase text-blue-400 tracking-wider flex items-center gap-2">
                    <Sliders className="h-4.5 w-4.5 text-blue-400" /> Engine Power Core Command
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIsPlaying(!isPlaying)}
                      className="px-2.5 py-1 text-[10px] font-bold bg-blue-950/20 hover:bg-blue-900/15 text-blue-300 border border-[#1e293b] rounded-md flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="h-3 w-3 text-amber-500" /> Pause Simulation
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3 text-emerald-500" /> Resume Simulation
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* EMCON Strategy Buttons and Info */}
                <div className="mb-4">
                  <span className="text-slate-400 text-xs block mb-2 font-medium">EMCON (Stealth Mode) Policy:</span>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => setEmconMode('silent')}
                      className={`py-2 px-1 text-center rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                        controlState.emconMode === 'silent'
                          ? 'bg-[#10b981]/10 border-[#10b981]/50 text-[#10b981] shadow-lg shadow-emerald-950/20'
                          : 'bg-blue-950/10 border-[#1e293b] text-slate-400 hover:bg-blue-900/10 hover:text-slate-200'
                      }`}
                    >
                      <EyeOff className="h-3.5 w-3.5 mx-auto mb-1" />
                      SILENT
                    </button>
                    <button
                      onClick={() => setEmconMode('transit')}
                      className={`py-2 px-1 text-center rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                        controlState.emconMode === 'transit'
                          ? 'bg-blue-500/10 border-blue-500/50 text-blue-400 shadow-lg shadow-blue-950/20'
                          : 'bg-blue-950/10 border-[#1e293b] text-slate-400 hover:bg-blue-900/10 hover:text-slate-200'
                      }`}
                    >
                      <Waves className="h-3.5 w-3.5 mx-auto mb-1" />
                      TRANSIT
                    </button>
                    <button
                      onClick={() => setEmconMode('dash')}
                      className={`py-2 px-1 text-center rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                        controlState.emconMode === 'dash'
                          ? 'bg-amber-500/10 border-amber-500/55 text-amber-400 shadow-lg shadow-amber-950/20'
                          : 'bg-blue-950/10 border-[#1e293b] text-slate-400 hover:bg-blue-900/10 hover:text-slate-200'
                      }`}
                    >
                      <Zap className="h-3.5 w-3.5 mx-auto mb-1" />
                      WAR DASH
                    </button>
                  </div>
                  
                  <div className="mt-2.5 p-2 bg-[#050608]/95 rounded-lg text-[11px] leading-relaxed border border-[#1e293b] text-slate-400">
                    {controlState.emconMode === 'silent' && (
                      <p className="text-emerald-400/95">
                        ✓ <strong>Extreme Stealth constraint:</strong> Hardcap electrode voltage below {BUBBLE_THRESHOLD_VOLTS}V. Suppresses chemical noise from micro-bubble fizz entirely. Compensation module alters magnetic intensity relative to seawater resistance.
                      </p>
                    )}
                    {controlState.emconMode === 'transit' && (
                      <p className="text-cyan-400/95">
                        ⚡ <strong>Balanced Cruise Profile:</strong> Moderate speeds. Adaptive voltage allows slight peak currents but targets zero hydrodynamic resonance.
                      </p>
                    )}
                    {controlState.emconMode === 'dash' && (
                      <p className="text-amber-400/95">
                        ⚠ <strong>Unconstrained Operations:</strong> High-speed military maneuver override. Disregards bubble limits to prioritize top sprint speeds. Maximum thrust output.
                      </p>
                    )}
                    {controlState.emconMode === 'quenched' && (
                      <p className="text-rose-450">
                        ✕ <strong>Superconductors Quenched:</strong> Magnets discharged to energy grid. Thrust suspended. Evaded magnetic detection, current thrust capability: 0 N.
                      </p>
                    )}
                  </div>
                </div>

                {/* Ramping Target Range */}
                <div className="mt-4">
                  <div className="flex justify-between items-center text-xs mb-1">
                    <span className="text-slate-300 flex items-center gap-1">
                      Set Target Propulsion Force:
                    </span>
                    <span className="text-blue-300 font-bold text-sm bg-blue-950/60 border border-[#1e293b] px-2 py-0.5 rounded">
                      {targetThrust.toFixed(1)} N
                    </span>
                  </div>
                  
                  <input 
                    type="range"
                    min="0"
                    max="150"
                    step="1"
                    disabled={controlState.emconMode === 'quenched'}
                    value={targetThrust}
                    onChange={(e) => setTargetThrust(parseFloat(e.target.value))}
                    className="w-full accent-blue-400 disabled:opacity-20 disabled:cursor-not-allowed h-2 bg-[#080a0f] rounded-lg appearance-none cursor-pointer"
                  />
                  
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                    <span>0 N (Static Drift)</span>
                    <span>150 N (Heavy Sprint Thrust)</span>
                  </div>
                </div>

                {/* Adaptive compensator active status toggle */}
                <div className="mt-5 p-3 bg-[#050608]/95 rounded-lg border border-[#1e293b] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="h-4 w-4 text-[#10b981] shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-slate-200">
                        Dynamic Salinity Compensator
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Auto-tuning Voltage & Helix flux mapping
                      </div>
                    </div>
                  </div>
                  <div className="px-2.5 py-1 text-[10px] bg-[#10b981]/10 text-[#10b981] rounded-full border border-emerald-900/30 font-semibold uppercase">
                    Always On
                  </div>
                </div>

              </div>

            </section>

            {/* Right Column: Dynamic Gauges & Realtime Graph Output (7 Grid Cols) */}
            <section className="lg:col-span-7 flex flex-col gap-6">
              
              {/* Core Realtime Diagnostics Meter Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 font-mono">
                
                {/* Gauge 1: Actual Thrust */}
                <div className="bg-[#0c0f17]/90 border border-[#1e293b] p-4 rounded-xl flex flex-col items-center justify-center text-center relative overflow-hidden">
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider block mb-1">
                    Actual Propulsion
                  </span>
                  <div className="my-1.5 flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold tracking-tight text-white">
                      {controlState.actualThrust.toFixed(1)}
                    </span>
                    <span className="text-[11px] text-blue-400">N</span>
                  </div>
                  <div className="w-full bg-[#050608] h-1.5 rounded-full overflow-hidden mt-1 mt-auto border border-[#1e293b]">
                    <div 
                      className="bg-blue-400 h-full transition-all duration-300"
                      style={{ width: `${Math.min(100, (controlState.actualThrust / 150) * 100)}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-2 font-mono">
                    Thrust Yield: {((controlState.actualThrust / Math.max(1, targetThrust)) * 100).toFixed(0)}%
                  </span>
                </div>

                {/* Gauge 2: Magnetic Flux (Tesla) */}
                <div className="bg-[#0c0f17]/90 border border-[#1e293b] p-4 rounded-xl flex flex-col items-center justify-center text-center relative overflow-hidden">
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider block mb-1">
                    CRYONIC CORE FLUX
                  </span>
                  <div className="my-1.5 flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold tracking-tight text-blue-400">
                      {controlState.magneticOutput.toFixed(2)}
                    </span>
                    <span className="text-[11px] text-blue-400 font-bold">T</span>
                  </div>
                  <div className="w-full bg-[#050608] h-1.5 rounded-full overflow-hidden mt-1 mt-auto border border-[#1e293b]">
                    <div 
                      className="bg-blue-500 h-full transition-all duration-300"
                      style={{ width: `${(controlState.magneticOutput / 4.0) * 100}%` }}
                    />
                  </div>
                  {/* MAD risk state info */}
                  <span className={`text-[10px] font-bold mt-2 ${
                    controlState.madRisk === 'HIGH' ? 'text-rose-400' : controlState.madRisk === 'MEDIUM' ? 'text-amber-450' : 'text-[#10b981]'
                  }`}>
                    🛡 MAD Signature: {controlState.madRisk}
                  </span>
                </div>

                {/* Gauge 3: Seawater Electrode Voltage */}
                <div className="bg-[#0c0f17]/90 border border-[#1e293b] p-4 rounded-xl flex flex-col items-center justify-center text-center relative overflow-hidden col-span-2 sm:col-span-1">
                  <span className="text-[11px] text-slate-400 uppercase tracking-wider block mb-1">
                    ELECTRODE RAIL
                  </span>
                  <div className="my-1.5 flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold tracking-tight text-amber-450">
                      {controlState.electrodeVoltage.toFixed(2)}
                    </span>
                    <span className="text-[11px] text-amber-500">V</span>
                  </div>
                  <div className="w-full bg-[#050608] h-1.5 rounded-full overflow-hidden mt-1 mt-auto border border-[#1e293b]">
                    <div 
                      className={`h-full transition-all duration-300 ${
                        controlState.electrodeVoltage > BUBBLE_THRESHOLD_VOLTS ? 'bg-amber-500' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${(controlState.electrodeVoltage / 12.0) * 100}%` }}
                    />
                  </div>
                  <span className={`text-[10px] font-bold mt-2 ${
                    controlState.electrodeVoltage > BUBBLE_THRESHOLD_VOLTS ? 'text-amber-500' : 'text-emerald-400'
                  }`}>
                    {controlState.electrodeVoltage > BUBBLE_THRESHOLD_VOLTS ? '⚠ BUBBLES GENERATING' : '✓ CAVITATION SILENE'}
                  </span>
                </div>

              </div>

              {/* Graphical Telemetry Monitor Card */}
              <div className="bg-[#0c0f17]/90 backdrop-blur-md rounded-xl border border-[#1e293b] p-5 shadow-2xl flex-1 flex flex-col min-h-[300px]">
                <div className="flex flex-wrap justify-between items-center mb-4 gap-2">
                  <div>
                    <h3 className="text-sm font-mono uppercase text-slate-300 tracking-wider flex items-center gap-2">
                      <Activity className="h-4 w-4 text-blue-400 animate-pulse" /> Oscilloscope Signal Feed
                    </h3>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Realtime logging of hydrodynamic torque, sound metrics, & MAD anomalies indices.
                    </p>
                  </div>
                  <div className="flex gap-1.5 bg-[#050608] p-1.5 rounded-lg border border-[#1e293b] text-[10px] font-mono">
                    <span className="flex items-center gap-1.5 px-2 text-slate-300">
                      <span className="w-2 h-2 rounded bg-blue-400" /> Thrust (N)
                    </span>
                    <span className="flex items-center gap-1.5 px-2 text-slate-300">
                      <span className="w-2 h-2 rounded bg-indigo-400" /> Flux (T)
                    </span>
                    <span className="flex items-center gap-1.5 px-2 text-slate-300">
                      <span className="w-2 h-2 rounded bg-rose-400" /> Acoustic (dB)
                    </span>
                  </div>
                </div>

                <div className="h-56 w-full mt-auto text-slate-400 select-none">
                  {telemetry.length === 0 ? (
                    <div className="h-full w-full flex items-center justify-center text-xs font-mono text-slate-500">
                      Waiting for simulator thread loop sync...
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={telemetry} margin={{ top: 5, right: 10, left: -25, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="time" stroke="#475569" tickFormatter={(val) => `t+${val}`} strokeWidth={0.5} style={{ fontSize: '9px', fontFamily: 'monospace' }} />
                        <YAxis stroke="#475569" strokeWidth={0.5} style={{ fontSize: '9px', fontFamily: 'monospace' }} />
                        <Tooltip 
                          contentStyle={{ backgroundColor: '#0c0f17', borderColor: '#1e293b', borderRadius: '8px', fontSize: '11px', color: '#cbd5e1' }}
                          labelStyle={{ color: '#60a5fa', fontWeight: 'bold' }}
                        />
                        <Line type="monotone" dataKey="actualThrust" stroke="#3b82f6" strokeWidth={2} dot={false} isAnimationActive={false} />
                        <Line type="monotone" dataKey="magneticField" stroke="#818cf8" strokeWidth={1} dot={false} isAnimationActive={false} />
                        <Line type="monotone" dataKey="acousticNoise" stroke="#f43f5e" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
                
                {/* Custom system warning logs bar */}
                <div className="mt-3 grid grid-cols-2 gap-4 text-xs font-mono border-t border-[#1e293b] pt-3">
                  <div className="flex items-start gap-2 bg-[#050608]/40 p-2 rounded border border-[#1e293b]">
                    <Volume2 className="h-4 w-4 text-[#10b981] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-[10px] text-slate-500">ACOUSTIC RATING</div>
                      <div className={`font-bold mt-0.5 ${
                        controlState.acousticRisk === 'CRITICAL' ? 'text-rose-450 animate-pulse' : controlState.acousticRisk === 'ELEVATED' ? 'text-amber-500' : 'text-[#10b981]'
                      }`}>
                        {controlState.acousticRisk === 'CRITICAL' ? 'CRITICAL - MICRO-FIBRILLATION' : controlState.acousticRisk === 'ELEVATED' ? 'ELEVATED - LOW CRACKLE' : 'NOMINAL SILENCE'}
                      </div>
                      {controlState.bubbleCount > 0 && (
                        <div className="text-[9px] text-amber-500 font-bold">~{controlState.bubbleCount} micro-bubbles logged/sec</div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-start gap-2 bg-[#050608]/40 p-2 rounded border border-[#1e293b]">
                    <Shield className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-[10px] text-slate-500">MAD SENSING EVASION</div>
                      <div className={`font-bold mt-0.5 ${
                        controlState.madRisk === 'HIGH' ? 'text-rose-450 animate-pulse' : controlState.madRisk === 'MEDIUM' ? 'text-amber-500' : 'text-[#10b981]'
                      }`}>
                        {controlState.madRisk === 'HIGH' ? 'HIGH RISK DETECTION' : controlState.madRisk === 'MEDIUM' ? 'STABLE TRANSITIONAL SIGNATURE' : 'SAFE FORWARD STEALTH'}
                      </div>
                      <div className="text-[9px] text-slate-500">Coil Field: {controlState.magneticOutput.toFixed(2)} Tesla max</div>
                    </div>
                  </div>
                </div>

              </div>

            </section>

            {/* Bottom Section: Realtime System Flight Computer Registers & Logs */}
            <section className="lg:col-span-12 grid grid-cols-1 md:grid-cols-3 gap-6">
              
              {/* Flight Register Log */}
              <div className="bg-[#0c0f17]/90 border border-[#1e293b] rounded-xl p-5 md:col-span-2 flex flex-col h-[280px]">
                <div className="flex justify-between items-center border-b border-[#1e293b] pb-2 mb-3">
                  <h3 className="text-sm font-mono text-slate-300 font-bold flex items-center gap-2">
                    <Activity className="h-4 w-4 text-blue-400" /> Real-time System Log Feed & Registers
                  </h3>
                  <button 
                    onClick={() => {
                      setLogs([{ id: '1', time: new Date().toTimeString().split(' ')[0], msg: 'Cleared register logs.', type: 'info' }]);
                    }}
                    className="text-[10px] text-blue-300 hover:text-blue-100 font-mono uppercase bg-blue-950/30 border border-[#1e293b] px-2.5 py-1 rounded cursor-pointer transition-all"
                  >
                    Clear Logs
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-1.5 font-mono text-[11px] pr-2 scrollbar-thin scrollbar-thumb-slate-800">
                  <AnimatePresence initial={false}>
                    {logs.map((log) => (
                      <motion.div
                        key={log.id}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0 }}
                        className={`py-1 px-2 rounded ${
                          log.type === 'alert' 
                            ? 'bg-rose-950/20 text-rose-300 border border-rose-900/40' 
                            : log.type === 'warn'
                            ? 'bg-amber-950/15 text-amber-300 border border-amber-900/30'
                            : log.type === 'success'
                            ? 'bg-emerald-950/15 text-[#10b981] border border-emerald-900/30'
                            : 'bg-[#050608]/40 text-slate-350 border border-transparent'
                        }`}
                      >
                        <span className="text-slate-500 select-none">[{log.time}]</span>{' '}
                        <span className="font-semibold">{log.msg}</span>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </div>

              {/* Dynamic Compensation Tuning Stats Form Panel */}
              <div className="bg-[#0c0f17]/90 border border-[#1e293b] rounded-xl p-5 flex flex-col h-[280px]">
                <h3 className="text-sm font-mono text-slate-300 font-bold flex items-center gap-2 border-b border-[#1e293b] pb-2 mb-3">
                  <Sparkles className="h-4 w-4 text-blue-400" /> Embedded Compensator Status
                </h3>
                
                <div className="space-y-3 font-mono text-xs flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-[11px] border-b border-[#1e293b]/40 pb-1">
                      <span className="text-slate-500">LORENTZ CONSTANT:</span>
                      <span className="text-slate-300">F = B * I * L</span>
                    </div>
                    <div className="flex justify-between items-center text-[11px] border-b border-[#1e293b]/40 pb-1">
                      <span className="text-slate-500">CHANNEL WIDTH L:</span>
                      <span className="text-slate-305">{COIL_LENGTH} m</span>
                    </div>
                    <div className="flex justify-between items-center text-[11px] border-b border-[#1e293b]/40 pb-1">
                      <span className="text-slate-500">FLOW CONDUCTANCE:</span>
                      <span className="text-emerald-450 font-bold">{(1 / waterResistance).toFixed(3)} S</span>
                    </div>
                    <div className="flex justify-between items-center text-[11px] border-b border-[#1e293b]/40 pb-1">
                      <span className="text-slate-500">CALCULATED RAW CURRENT:</span>
                      <span className="text-amber-500 font-bold">{controlState.electrodeCurrent.toFixed(1)} A</span>
                    </div>
                    <div className="flex justify-between items-center text-[11px]">
                      <span className="text-slate-500">IDEAL ELECTROMOTIVE RESISTANCE:</span>
                      <span className="text-indigo-400">{waterResistance.toFixed(2)} Ohms</span>
                    </div>
                  </div>

                  <div className="p-2.5 bg-[#050608]/90 rounded-lg border border-[#1e293b] text-[10px] leading-snug text-slate-400">
                    <span className="text-blue-400 font-bold block mb-1">COMPENSATION RULE:</span>
                    As water salinity shifts from 35 PSU standard average to coastal levels, electrical resistance <span className="text-slate-200 italic">increases</span>. The simulator actively scales the required driving voltage upwards to force current parity, shielding magnetic coil ramp profiles.
                  </div>
                </div>
              </div>

            </section>
          </>
        )}

        {/* Tab 2: Scientific Principles */}
        {activeTab === 'theory' && (
          <section className="lg:col-span-12 flex flex-col gap-6 font-mono">
            <div className="bg-[#0c0f17]/90 border border-[#1e293b] p-6 rounded-xl relative overflow-hidden">
              <div className="absolute top-0 right-0 w-64 h-64 bg-blue-500/5 rounded-full filter blur-2xl"></div>
              
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2 mb-4 border-b border-[#1e293b] pb-2">
                <Gauge className="h-5 w-5 text-blue-400" /> Magnetohydrodynamic (MHD) Propulsion Physics
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-xs text-slate-400 leading-relaxed">
                <div>
                  <h3 className="text-white font-bold mb-2">How Lorentz Force Thrust Works</h3>
                  <p className="mb-4">
                    Unlike standard diesel/electric submarines that rely on mechanical propellers or impellers, MHD propulsion operates purely on electromagnetism.
                  </p>
                  <p className="mb-4">
                    Natural seawater is rich in sodium ($Na^+$) and chloride ($Cl^-$) ions, making it a good electrical conductor (an electrolyte). 
                    When the drone's dual-thruster channel drives an electrical current density ($J$) across the electrodes, a perpendicular magnetic field ($B$) is applied from internal superconducting magnets.
                  </p>
                  <p className="bg-[#050608]/90 p-4 rounded-lg border border-[#1e293b] text-xs text-slate-200 mb-4 flex flex-col">
                    <span className="text-blue-400 font-bold uppercase tracking-wider mb-2">Vector Force Math:</span>
                    <span>F = I &times; B &middot; K</span>
                    <span className="text-[11px] text-slate-500 mt-2">Force is completely perpendicular to both the electric current vector and magnetic lines of flux, forcing seawater out of the thruster exhaust canal smoothly.</span>
                  </p>
                </div>

                <div>
                  <h3 className="text-white font-bold mb-2">The Dual Stealth Challenges</h3>
                  <p className="mb-4 font-sans text-sm">
                    Implementing MHD propulsion on quiet transiting robotic craft introduces unique military stealth constraints:
                  </p>
                  
                  <div className="space-y-4 text-xs">
                    <div className="p-3 bg-[#050608]/90 rounded-lg border border-[#1e293b]">
                      <span className="text-amber-500 font-bold block mb-1">1. Acoustic Bubble Masking (Electrolysis Threshold)</span>
                      When the voltage across the seawater electrodes rises above <strong>{BUBBLE_THRESHOLD_VOLTS}V</strong>, electrolysis occurs, generating small bubbles of hydrogen gas ($H_2$) at the cathode and chlorine gas ($Cl_2$) at the anode. These micro-bubbles burst inside the channel, creating high-frequency acoustic "hiss" easily detected by hostile passive sonar arrays.
                    </div>

                    <div className="p-3 bg-[#050608]/90 rounded-lg border border-[#1e293b]">
                      <span className="text-blue-400 font-bold block mb-1">2. MAD Detection Suppressing (Magnetic Ramping)</span>
                      Magnetometers on aircraft and maritime sensor arrays (MAD - Magnetic Anomaly Detection) detect sharp spikes or changes in magnetic flux. Fast-moving currents in magnetic coil circuits create dynamic magnetic signals; hence, magnetic coils must perform linear voltage ramp steps, maintaining smooth rates of flux transition.
                    </div>
                  </div>
                </div>
              </div>

              {/* Dynamic compensator flow equation illustration */}
              <div className="mt-8 bg-[#050608]/90 p-5 rounded-xl border border-[#1e293b]">
                <h4 className="text-white font-semibold flex items-center gap-2 mb-3">
                  <RefreshCw className="h-4 w-4 text-[#10b981]" /> Embedded Dynamic Adaptive Salinity Compensator Algorithm
                </h4>
                <p className="text-slate-500 leading-relaxed mb-4">
                  Seawater salinity alters ion counts. Standard oceans measure around 35 PSU, whereas brackish channels fall below 15 PSU. Highly non-linear electrical resistance changes require adaptive loop scaling:
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-center">
                  <div className="p-3 bg-blue-950/10 rounded-lg border border-[#1e293b]">
                    <div className="text-slate-500 text-[10px]">1. MEASURABLE SALINITY STATE</div>
                    <div className="text-slate-300 font-bold mt-1">S = {salinity} PSU</div>
                    <div className="text-slate-500 text-[9px] mt-1">Temp = {temperature}°C</div>
                  </div>
                  <div className="p-3 bg-blue-950/10 rounded-lg border border-[#1e293b] flex flex-col justify-center">
                    <div className="text-slate-500 text-[10px]">2. VOLTAGE COMPRESSION OVERRIDE</div>
                    <div className="text-[#10b981] font-bold mt-1">E_comp = (ideal_V / conductivity)</div>
                  </div>
                  <div className="p-3 bg-blue-950/10 rounded-lg border border-[#1e293b]">
                    <div className="text-blue-400 font-bold">Dynamic B Compensation</div>
                    <div className="text-slate-500 text-[9px] mt-1">Increases super-conducting coil tesla to protect the electrode voltage bounds</div>
                  </div>
                </div>
              </div>

            </div>
          </section>
        )}

        {/* Tab 3: Dedicated diagnostics */}
        {activeTab === 'diagnostics' && (
          <section className="lg:col-span-12 flex flex-col gap-6 font-mono">
            <div className="bg-[#0c0f17]/90 border border-[#1e293b] p-5 rounded-xl">
              <h2 className="text-xs font-bold uppercase text-slate-100 tracking-wider mb-4 border-b border-[#1e293b] pb-2 flex items-center gap-2">
                <Activity className="h-5 w-5 text-blue-400 animate-spin" /> Virtual Embedded Register Watch & Diagnostic Matrix
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-300">
                
                {/* Simulated C++ register fields */}
                <div className="p-4 bg-[#050608]/95 rounded-lg border border-[#1e293b]">
                  <h3 className="text-blue-400 font-bold mb-3 border-b border-[#1e293b] pb-1 flex items-center justify-between">
                    <span>MHD CORE REGISTERS</span>
                    <span className="text-[10px] text-slate-500">MAPPED ON SPI</span>
                  </h3>
                  <div className="space-y-2 font-mono">
                    <div className="flex justify-between">
                      <span className="text-slate-550">0x00FF1 (B_VAL_DAC)</span>
                      <span className="text-slate-300">{(controlState.magneticOutput * 1638).toFixed(0)} (HEX)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-550">0x00FF2 (VOLT_PWM)</span>
                      <span className="text-slate-300">{(controlState.electrodeVoltage * 21.25).toFixed(0)} Duty</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-550">0x00FF3 (SAL_SENS)</span>
                      <span className="text-slate-300">{(salinity / 45 * 1024).toFixed(0)} Analog Code</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-550">0x00FF4 (TEMP_SENS)</span>
                      <span className="text-slate-300">{(temperature + 10).toFixed(1)} Differential mV</span>
                    </div>
                    <div className="flex justify-between border-t border-[#1e293b]/80 pt-2 text-[10px]">
                      <span className="text-slate-550">EMI NOISE FLOOR:</span>
                      <span className="text-[#10b981] font-bold">~ 18.2 dBm</span>
                    </div>
                  </div>
                </div>

                {/* Simulated C++ Control Loop Logic */}
                <div className="p-4 bg-[#050608]/95 rounded-lg border border-[#1e293b] md:col-span-2">
                  <h3 className="text-blue-400 font-bold mb-2 border-b border-[#1e293b] pb-1">
                    C++ EMBEDDED CONSOLE CODE MATCHING FRAMEWORK
                  </h3>
                  <p className="text-[11px] text-slate-550 mb-3 leading-relaxed">
                    This simulates the dynamic firmware logic run in our flight controller RTOS to safely compensate for salinity and enforce acoustic protection:
                  </p>
                  
                  <pre className="bg-[#050608] p-3 rounded-md border border-[#1e293b] text-[10px] text-emerald-450 font-mono overflow-x-auto leading-relaxed max-h-40 overflow-y-auto">
{`// Executed every control step
void adjust_mhd_compensation() {
  float water_resistance = channel_length / (channel_area * water_salinity * 0.12f);
  float needed_v = (target_thrust * water_resistance) / (current_b + 0.015f);

  if (emcon_mode == EMCON_SILENT && needed_v > BUBBLE_THRESHOLD) {
    // Acoustic preservation cap
    current_electrode_voltage = BUBBLE_THRESHOLD;
    // Compensation: scale up magnetic flux B up to superconducting safety limits
    float comp_b = target_thrust / (BUBBLE_THRESHOLD * 10.0f);
    target_b = min(4.0f, comp_b);
  } else {
    current_electrode_voltage = needed_v;
    target_b = sqrt(target_thrust * 0.05f);
  }

  // Smooth MAD ramping
  ramp_magnetic_coils(target_b);
}`}
                  </pre>
                </div>

              </div>

              {/* Data Export / diagnostics details */}
              <div className="mt-6 p-4 bg-[#050608]/40 rounded-lg border border-[#1e293b] flex flex-col sm:flex-row justify-between items-center gap-4">
                <div className="flex items-center gap-3">
                  <Info className="h-5 w-5 text-blue-400 shrink-0" />
                  <p className="text-xs text-slate-500 max-w-xl">
                    By simulating the physics of water resistance ratios with real-time temperature fluctuations, this model validates sub-surface transit security parameters in dynamic salinity ranges.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button 
                    onClick={() => {
                      addLog('Telemetry Binary Frame Saved to GCS Buffer successfully.', 'success');
                    }}
                    className="px-3 py-1.5 bg-blue-950/40 hover:bg-blue-900/15 text-blue-300 border border-[#1e293b] rounded-md text-xs font-bold transition-colors cursor-pointer"
                  >
                    Export BIN Telemetry Grid
                  </button>
                </div>
              </div>

            </div>
          </section>
        )}

      </main>

      {/* Styled Footer */}
      <footer className="border-t border-[#1e293b] bg-[#0c0f17] py-4 px-6 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2 font-mono text-[11px] text-slate-500 font-mono">
          <span>© 2026 Magnetohydrodynamic Marine Stealth Command</span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#10b981]" /> Ground Connection: SECURE
          </span>
        </div>
      </footer>

    </div>
  );
}
