export interface PropulsionSensors {
  salinity: number;         // PSU (Practical Salinity Units, 0 to 45)
  temperature: number;      // °C (0 to 40)
  conductivity: number;     // S/m (Siemens per meter)
  fluidFlowRate: number;    // L/s
}

export interface ControlState {
  targetThrust: number;     // Newtons (0 to 150)
  actualThrust: number;     // Newtons
  magneticOutput: number;   // Tesla (0 to 4.0)
  electrodeVoltage: number; // Volts (0 to 12)
  electrodeCurrent: number; // Amperes
  dynamicCompensation: boolean;
  emconMode: 'silent' | 'transit' | 'dash' | 'quenched';
  madRisk: 'LOW' | 'MEDIUM' | 'HIGH';
  acousticRisk: 'NOMINAL' | 'ELEVATED' | 'CRITICAL';
  isQuenched: boolean;
  bubbleCount: number;
}

export interface TelemetryPoint {
  time: number;
  targetThrust: number;
  actualThrust: number;
  voltage: number;
  magneticField: number;
  acousticNoise: number; // dB
  madRiskIndex: number; // 0 to 100
}
