export type AreaState = 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | 'GREY';

export type DataFreshnessStatus =
  | 'live'
  | 'recently_updated'
  | 'updated'
  | 'delayed'
  | 'stale'
  | 'unavailable'
  | 'not_connected'
  | 'insufficient_data';

export type FeatureClassification = 'REAL' | 'SIMULATED' | 'PLANNED' | 'UNAVAILABLE';

export type EvidenceTier =
  | 'raw'
  | 'processed'
  | 'prediction'
  | 'interpretation'
  | 'risk'
  | 'farmer_confirmed'
  | 'expert_confirmed';

export type UncertaintyCode =
  | 'no_satellite_observation'
  | 'satellite_too_cloudy'
  | 'satellite_processing_failed'
  | 'satellite_pixels_insufficient'
  | 'drone_not_georeferenced'
  | 'drone_quality_insufficient'
  | 'unsupported_crop'
  | 'unsupported_disease_class'
  | 'crop_doctor_low_confidence'
  | 'soil_ocr_uncertain'
  | 'soil_units_ambiguous'
  | 'sensor_disconnected'
  | 'sensor_calibration_unknown'
  | 'weather_unavailable'
  | 'historical_data_insufficient'
  | 'conflicting_evidence';

export type AreaUnit = 'acres' | 'hectares';
export type TempUnit = 'C' | 'F';

export type LngLatTuple = [number, number];

export interface GeoPolygon {
  type: 'Polygon';
  coordinates: LngLatTuple[][];
}

export interface BoundaryVersion {
  versionId: string;
  versionNo: number;
  geometry: GeoPolygon;
  areaSqm: number;
  areaAcres: number;
  perimeterMeters: number;
  createdAt: string;
  reason: string;
}

export interface FarmSection {
  id: string;
  farmId: string;
  name: string;
  colorHex: string;
  geometry: GeoPolygon;
  areaSqm: number;
  areaAcres: number;
  cropName: string;
  variety: string;
  plantingDate: string | null;
  growthStage: string;
  stageSource: 'farmer_confirmed' | 'date_estimated';
  areaState: AreaState;
  versionNo: number;
  updatedAt: string;
}

export interface MainNodeConfig {
  enabled: boolean;
  priceInr: number; // Base ₹750 Main Node
  rainSensor: true; // FIXED x1
  waterPump: true; // FIXED x1 (Actuator)
  turbidity: boolean; // OPTIONAL x1
  tds: boolean; // OPTIONAL x1
  phLevel: boolean; // OPTIONAL x1
}

export interface SubMainNodeConfig {
  zoneIndex: number;
  zoneName: string;
  enabled: boolean;
  // STM32 Zone Sub-Node
  dht11: true; // FIXED x1 (Temperature & Humidity)
  mq135: true; // FIXED x1 (Air Quality ppm)
  soilMoistureV02: true; // FIXED x1 (Capacitive Soil Moisture v0.2)
  mq2: true; // FIXED x1 (Smoke / Gas Leak)
}

export interface FarmHardwareConfig {
  mainNode: MainNodeConfig;
  subMainNodes: SubMainNodeConfig[];
}

export interface FarmerGovernmentProfile {
  fullName: string;
  mobileNumber: string;
  village: string;
  farmerPhotoDataUrl: string | null;
  aadhaarNumber: string;
  aadhaarPhotoDataUrl: string | null;
  pmKisanId: string;
  kccNumber: string;
  landRecordNumber: string;
  soilHealthCardId: string;
}

export interface FarmSummary {
  id: string;
  /** Database id, set once the farm has been uploaded to the user's account. */
  cloudId?: string;
  name: string;
  description: string;
  location: string;
  state: string;
  district: string;
  country: string;
  centroid: LngLatTuple;
  areaSqm: number;
  areaAcres: number;
  sectionsCount: number;
  activeCrops: string[];
  farmType: string;
  ownership: string;
  status: 'active' | 'archived';
  createdAt: string;
  intelligenceCoveragePct: number;
  sensorsConnected: boolean;
  lastSatelliteAt: string | null;
  lastWeatherAt: string | null;
  isDemoRecord: boolean;
  boundary: GeoPolygon;
  boundaryVersions: BoundaryVersion[];
  sections: FarmSection[];
  hardwareConfig?: FarmHardwareConfig;
  farmerProfile?: FarmerGovernmentProfile;
}

export interface EvidenceStep {
  tier: EvidenceTier;
  title: string;
  source: string;
  timestamp: string | null;
  summary: string;
  modelVersion?: string;
}
