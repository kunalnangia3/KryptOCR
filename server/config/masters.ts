export const EXCEL_26_COLUMNS = [
  'Sr No',
  'Location',
  'NAME',
  'Aadhaar no',
  'Date of Birth',
  'Gender',
  'Religion',
  'Vulnerability',
  'Annual Income',
  'Educational Qualification',
  'Contact no of Trainee',
  'Assessment Date',
  'DL No',
  'DL Type',
  'LICENSE EXPIRY DATE',
  'No. Of Dependent Family Members',
  'Owner / Driver',
  'ABHA no',
  'Job Role',
  'Job code',
  'Email Address of Trainee',
  'You Tube',
  'Facebook',
  'Instagram',
  'eKYC Status',
  'eKYC Remarks',
] as const;

export const TRAINING_CENTRES = [
  { code: 'MH-KHG', name: 'Kharghar Navi Mumbai' },
  { code: 'MH-PUN', name: 'Pune Pimpri-Chinchwad' },
  { code: 'KA-BLR', name: 'Bengaluru Peenya' },
  { code: 'TN-CHN', name: 'Chennai Sriperumbudur' },
  { code: 'TG-HYD', name: 'Hyderabad Patancheru' },
  { code: 'GJ-AMD', name: 'Ahmedabad Sanand' },
  { code: 'DL-NCR', name: 'Gurugram Manesar' },
  { code: 'RJ-JPR', name: 'Jaipur Vishwakarma' },
  { code: 'UP-LKO', name: 'Lucknow Amausi' },
  { code: 'WB-KOL', name: 'Kolkata Dankuni' },
] as const;

// 50 consistently spelled Indian training-centre sub-locations mapped to the 10 regional hubs
export const LOCATION_MASTER: { location: string; centre: string; stateCode: string; rtoCode: string }[] = [
  { location: 'Kharghar Sector 11, Navi Mumbai', centre: 'Kharghar Navi Mumbai', stateCode: 'MH', rtoCode: '46' },
  { location: 'Panvel Kalamboli Hub, Navi Mumbai', centre: 'Kharghar Navi Mumbai', stateCode: 'MH', rtoCode: '46' },
  { location: 'Taloja MIDC Gate 2, Navi Mumbai', centre: 'Kharghar Navi Mumbai', stateCode: 'MH', rtoCode: '46' },
  { location: 'Vashi Turbhe Depot, Navi Mumbai', centre: 'Kharghar Navi Mumbai', stateCode: 'MH', rtoCode: '43' },
  { location: 'Bhiwandi Logistics Park, Thane', centre: 'Kharghar Navi Mumbai', stateCode: 'MH', rtoCode: '04' },

  { location: 'Pimpri Bhosari MIDC, Pune', centre: 'Pune Pimpri-Chinchwad', stateCode: 'MH', rtoCode: '14' },
  { location: 'Chakan Auto Cluster, Pune', centre: 'Pune Pimpri-Chinchwad', stateCode: 'MH', rtoCode: '14' },
  { location: 'Ranjangaon Freight Yard, Pune', centre: 'Pune Pimpri-Chinchwad', stateCode: 'MH', rtoCode: '12' },
  { location: 'Talegaon Dabhade Centre, Pune', centre: 'Pune Pimpri-Chinchwad', stateCode: 'MH', rtoCode: '14' },
  { location: 'Hadapsar Industrial Estate, Pune', centre: 'Pune Pimpri-Chinchwad', stateCode: 'MH', rtoCode: '12' },

  { location: 'Peenya Phase 2, Bengaluru', centre: 'Bengaluru Peenya', stateCode: 'KA', rtoCode: '02' },
  { location: 'Nelamangala Transport Nagar, Bengaluru', centre: 'Bengaluru Peenya', stateCode: 'KA', rtoCode: '52' },
  { location: 'Bommasandra Jigani Link, Bengaluru', centre: 'Bengaluru Peenya', stateCode: 'KA', rtoCode: '51' },
  { location: 'Hoskote Logistics Corridor, Bengaluru', centre: 'Bengaluru Peenya', stateCode: 'KA', rtoCode: '53' },
  { location: 'Bidadi Industrial Area, Ramanagara', centre: 'Bengaluru Peenya', stateCode: 'KA', rtoCode: '42' },

  { location: 'Sriperumbudur SIPCOT, Chennai', centre: 'Chennai Sriperumbudur', stateCode: 'TN', rtoCode: '21' },
  { location: 'Oragadam Mobility Park, Chennai', centre: 'Chennai Sriperumbudur', stateCode: 'TN', rtoCode: '19' },
  { location: 'Ambattur Industrial Estate, Chennai', centre: 'Chennai Sriperumbudur', stateCode: 'TN', rtoCode: '13' },
  { location: 'Ennore Port Freight Gate, Chennai', centre: 'Chennai Sriperumbudur', stateCode: 'TN', rtoCode: '03' },
  { location: 'Gummidipoondi Highway Hub, Tiruvallur', centre: 'Chennai Sriperumbudur', stateCode: 'TN', rtoCode: '20' },

  { location: 'Patancheru IDA Phase 1, Hyderabad', centre: 'Hyderabad Patancheru', stateCode: 'TG', rtoCode: '15' },
  { location: 'Shamshabad Cargo Terminal, Hyderabad', centre: 'Hyderabad Patancheru', stateCode: 'TG', rtoCode: '07' },
  { location: 'Medchal Auto Nagar, Hyderabad', centre: 'Hyderabad Patancheru', stateCode: 'TG', rtoCode: '08' },
  { location: 'Jeedimetla Industrial Zone, Hyderabad', centre: 'Hyderabad Patancheru', stateCode: 'TG', rtoCode: '09' },
  { location: 'Balanagar Transport Yard, Hyderabad', centre: 'Hyderabad Patancheru', stateCode: 'TG', rtoCode: '10' },

  { location: 'Sanand GIDC Gate 3, Ahmedabad', centre: 'Ahmedabad Sanand', stateCode: 'GJ', rtoCode: '01' },
  { location: 'Naroda Freight Terminal, Ahmedabad', centre: 'Ahmedabad Sanand', stateCode: 'GJ', rtoCode: '27' },
  { location: 'Changodar Highway Hub, Ahmedabad', centre: 'Ahmedabad Sanand', stateCode: 'GJ', rtoCode: '01' },
  { location: 'Aslali Logistics Park, Ahmedabad', centre: 'Ahmedabad Sanand', stateCode: 'GJ', rtoCode: '27' },
  { location: 'Mundra Corridor Staging, Gandhinagar', centre: 'Ahmedabad Sanand', stateCode: 'GJ', rtoCode: '18' },

  { location: 'IMT Manesar Sector 8, Gurugram', centre: 'Gurugram Manesar', stateCode: 'HR', rtoCode: '26' },
  { location: 'Bilaspur Chowk Transport Hub, Gurugram', centre: 'Gurugram Manesar', stateCode: 'HR', rtoCode: '55' },
  { location: 'Dharuhera NH48 Depot, Rewari', centre: 'Gurugram Manesar', stateCode: 'HR', rtoCode: '36' },
  { location: 'Faridabad Ballabgarh Yard, NCR', centre: 'Gurugram Manesar', stateCode: 'HR', rtoCode: '51' },
  { location: 'Kundli Border Freight Hub, Sonipat', centre: 'Gurugram Manesar', stateCode: 'HR', rtoCode: '10' },

  { location: 'Vishwakarma Industrial Area, Jaipur', centre: 'Jaipur Vishwakarma', stateCode: 'RJ', rtoCode: '14' },
  { location: 'Bagru Highway Training Yard, Jaipur', centre: 'Jaipur Vishwakarma', stateCode: 'RJ', rtoCode: '45' },
  { location: 'Sitapura Industrial Zone, Jaipur', centre: 'Jaipur Vishwakarma', stateCode: 'RJ', rtoCode: '14' },
  { location: 'Bhiwadi Freight Corridor, Alwar', centre: 'Jaipur Vishwakarma', stateCode: 'RJ', rtoCode: '02' },
  { location: 'Kishangarh Marble Transit Hub, Ajmer', centre: 'Jaipur Vishwakarma', stateCode: 'RJ', rtoCode: '01' },

  { location: 'Amausi Airport Logistics Park, Lucknow', centre: 'Lucknow Amausi', stateCode: 'UP', rtoCode: '32' },
  { location: 'Transport Nagar Kanpur Road, Lucknow', centre: 'Lucknow Amausi', stateCode: 'UP', rtoCode: '32' },
  { location: 'Chinhat Barabanki Link, Lucknow', centre: 'Lucknow Amausi', stateCode: 'UP', rtoCode: '41' },
  { location: 'Unnao Industrial Corridor, Kanpur', centre: 'Lucknow Amausi', stateCode: 'UP', rtoCode: '35' },
  { location: 'Raebareli Highway Depot, Lucknow', centre: 'Lucknow Amausi', stateCode: 'UP', rtoCode: '33' },

  { location: 'Dankuni Freight Complex, Hooghly', centre: 'Kolkata Dankuni', stateCode: 'WB', rtoCode: '11' },
  { location: 'Dhulagarh Truck Terminal, Howrah', centre: 'Kolkata Dankuni', stateCode: 'WB', rtoCode: '11' },
  { location: 'Kona Expressway Hub, Howrah', centre: 'Kolkata Dankuni', stateCode: 'WB', rtoCode: '12' },
  { location: 'Rajarhat New Town Depot, Kolkata', centre: 'Kolkata Dankuni', stateCode: 'WB', rtoCode: '07' },
  { location: 'Haldia Port Road Staging, Medinipur', centre: 'Kolkata Dankuni', stateCode: 'WB', rtoCode: '30' },
];

export const ALLOWED_GENDERS = ['Male', 'Female', 'Other', 'Not specified'] as const;

export const ALLOWED_RELIGIONS = [
  'Hindu',
  'Muslim',
  'Christian',
  'Sikh',
  'Buddhist',
  'Jain',
  'Other',
  'Not specified',
] as const;

export const ALLOWED_VULNERABILITIES = [
  'None declared',
  'Economically vulnerable',
  'Person with disability',
  'Scheduled Category',
  'Migrant Driver Household',
  'Other',
  'Not specified',
] as const;

export const ALLOWED_EDUCATION = [
  'Below 10th',
  '10th Pass',
  '12th Pass',
  'ITI',
  'Diploma',
  'Graduate',
  'Postgraduate',
  'Other',
  'Not specified',
] as const;

export const ALLOWED_OWNER_DRIVER = ['Owner', 'Driver'] as const;

export const ALLOWED_DL_TYPES: Record<string, { label: string; minAge: number }> = {
  MCWOG: { label: 'Motorcycle Without Gear', minAge: 18 },
  MCWG: { label: 'Motorcycle With Gear', minAge: 18 },
  LMV: { label: 'Light Motor Vehicle', minAge: 18 },
  'LMV-TR': { label: 'Light Motor Vehicle Transport', minAge: 20 },
  MGV: { label: 'Medium Goods Vehicle', minAge: 20 },
  HMV: { label: 'Heavy Motor Vehicle', minAge: 20 },
  HGMV: { label: 'Heavy Goods Motor Vehicle', minAge: 20 },
  HPMV: { label: 'Heavy Passenger Motor Vehicle', minAge: 20 },
  HTV: { label: 'Heavy Transport Vehicle', minAge: 20 },
  TRANS: { label: 'Transport Category Vehicle', minAge: 20 },
};

export const MASTERS_METADATA = {
  version: '2026.12.07-v1',
  lastUpdated: '2026-12-07',
  source: 'KryptOCR Refresher Operations Master Data + MoRTH Reference Licence Catalogue',
  updatePolicy:
    'Controlled master tables are versioned in source control; additions require Operations Lead + Data Protection approval and regression validation.',
  workloadConsistencyNote:
    '50 sample forms span 50 consistently spelled Indian locations across 10 regional training hubs to demonstrate multi-centre RBAC, location consistency, and per-centre analytics alongside the 50-form single-centre throughput target.',
  primaryBenchmarkCentre: 'Kharghar Navi Mumbai',
  dlCatalogueDisclaimer:
    'DL classes and minimum ages represent a configurable operational reference catalogue aligned with MoRTH motor vehicle categories, not a substitute for statutory legal verification.',
};

export const ALLOWED_ROLES = [
  'Centre Operator',
  'Reviewer',
  'Centre Manager',
  'Central Administrator',
  'Auditor',
] as const;

export type UserRole = (typeof ALLOWED_ROLES)[number];

export const VALIDATION_POLICY = {
  // Configurable starting confidence bands per governance baseline: >=95% High, 80-94.99% Medium, <80% Low
  startingHighConfidenceBand: 95.0,
  // Calibrated prototype auto-approval threshold for clean printed scans after local Tesseract benchmarking
  highConfidenceThreshold: 90.0,
  mediumConfidenceThreshold: 80.0,
  minIncomeInr: 24000,
  maxIncomeInr: 2500000,
  minDependents: 0,
  maxDependents: 15,
  expiryWarningDays: 90,
  expiredLicensePolicy: 'Failed' as 'Failed' | 'Pending review',
  // Completed Monday-Friday training week immediately preceding 2026-12-07
  trainingWeekStart: '2026-11-30',
  trainingWeekEnd: '2026-12-04',
  referenceDate: '2026-12-07',
};

