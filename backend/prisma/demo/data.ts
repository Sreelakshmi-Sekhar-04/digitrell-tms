/**
 * Demo dataset: one fictional shipper, its people, five fictional carriers, four lanes and 31 trips
 * spread over the last 12 weeks, covering every stage of the workflow. All names, numbers, emails
 * (.test domain) and phone numbers are made up. Loaded by `npm run demo:load` (see ./index.ts).
 */

export const DEMO_PASSWORD = 'Demo@123';

export const SHIPPER = { name: 'Vasudha Agro Foods Pvt Ltd', phone: '+919000010000' };

export const USERS = {
  lakshmi: {
    name: 'Lakshmi Menon',
    email: 'lakshmi.menon@vasudhafoods.test',
    phone: '+919000010001',
    role: 'LOGISTICS_HEAD',
    approvalLimit: 250000,
  },
  deepa: {
    name: 'Deepa Iyer',
    email: 'deepa.iyer@vasudhafoods.test',
    phone: '+919000010002',
    role: 'APPROVER',
    approvalLimit: 60000,
  },
  suresh: {
    name: 'Suresh Babu',
    email: 'suresh.babu@vasudhafoods.test',
    phone: '+919000010003',
    role: 'ACCOUNTS_PAYABLE',
    approvalLimit: 150000,
  },
  arjun: {
    name: 'Arjun Reddy',
    email: 'arjun.reddy@vasudhafoods.test',
    phone: '+919000010004',
    role: 'BOOKING_EXECUTIVE',
    approvalLimit: null,
  },
  // Invited but has not set a password yet: shows as "Invited" in Users.
  farhan: {
    name: 'Farhan Sheikh',
    email: 'farhan.sheikh@vasudhafoods.test',
    phone: '+919000010005',
    role: 'BOOKING_EXECUTIVE',
    approvalLimit: null,
    invited: true,
  },
} as const;
export type UserKey = keyof typeof USERS;

/** Carriers with their track record (trips, on-time %, days to POD, acceptance %). */
export const CARRIERS = {
  // contact and city: the shipper's carrier master; rateVsBudget: its agreed rates against the lane's usual budget.
  thirumala: {
    name: 'Thirumala Roadways',
    phone: '+919000020001',
    perf: [48, 95, 1.1, 92],
    code: 'TRW',
    state: 'TN',
    contact: 'Venkatesan R',
    city: 'Chennai',
    rateVsBudget: -0.02,
  },
  godavari: {
    name: 'Godavari Freight Lines',
    phone: '+919000020002',
    perf: [36, 91, 1.6, 89],
    code: 'GFL',
    state: 'TS',
    contact: 'Prasad Reddy',
    city: 'Hyderabad',
    rateVsBudget: -0.04,
  },
  nilgiri: {
    name: 'Nilgiri Logistics',
    phone: '+919000020003',
    perf: [27, 93, 1.4, 90],
    code: 'NLG',
    state: 'KA',
    contact: 'Ashok Gowda',
    city: 'Bengaluru',
    rateVsBudget: 0,
  },
  shivam: {
    name: 'Shivam Transport Co',
    phone: '+919000020004',
    perf: [31, 84, 3.2, 80],
    code: 'STC',
    state: 'MH',
    contact: 'Rahul Jadhav',
    city: 'Pune',
    rateVsBudget: -0.06,
  },
  konkan: {
    name: 'Konkan Cargo Movers',
    phone: '+919000020005',
    perf: [22, 89, 2.0, 86],
    code: 'KCM',
    state: 'MH',
    contact: 'Sameer Kulkarni',
    city: 'Mumbai',
    rateVsBudget: -0.03,
  },
} as const;
export type CarrierKey = keyof typeof CARRIERS;

export const ADDRESSES = [
  {
    name: 'Sriperumbudur Plant',
    city: 'Chennai',
    line1: 'Plot B-12, SIPCOT Industrial Park, Sriperumbudur',
    consigneeName: 'Vasudha Agro Foods Pvt Ltd',
    gstin: '33AAECV4821K1Z2',
    state: 'Tamil Nadu',
    pincode: '602105',
    kind: 'PICKUP',
    contactName: 'Balaji (dispatch)',
    contactPhone: '+919000030001',
    hours: '07:00–22:00',
  },
  {
    name: 'Whitefield DC',
    city: 'Bengaluru',
    line1: 'No. 41, EPIP Zone, Whitefield',
    consigneeName: 'Vasudha Agro Foods Pvt Ltd',
    gstin: '29AAECV4821K1Z6',
    state: 'Karnataka',
    pincode: '560066',
    kind: 'BOTH',
    contactName: 'Manjunath (stores)',
    contactPhone: '+919000030002',
    hours: '08:00–20:00',
  },
  {
    name: 'Bhiwandi Warehouse',
    city: 'Mumbai',
    line1: 'Gala 7, Rahnal Village, Bhiwandi',
    consigneeName: 'Vasudha Agro Foods Pvt Ltd',
    gstin: '27AAECV4821K1Z4',
    state: 'Maharashtra',
    pincode: '421302',
    kind: 'PICKUP',
    contactName: 'Sachin Patil',
    contactPhone: '+919000030003',
    hours: '24 h',
  },
  {
    name: 'Hinjewadi DC',
    city: 'Pune',
    line1: 'Survey 211, Phase 2, Hinjewadi',
    consigneeName: 'Pune Fresh Retail Pvt Ltd',
    gstin: '27AAHCP3390Q1Z7',
    state: 'Maharashtra',
    pincode: '411057',
    kind: 'DROP',
    contactName: 'Nikhil Deshmukh',
    contactPhone: '+919000030004',
    hours: '09:00–19:00',
  },
  {
    name: 'Kompally DC',
    city: 'Hyderabad',
    line1: 'Plot 9, Medchal Road, Kompally',
    consigneeName: 'Deccan Mart Pvt Ltd',
    gstin: '36AAFCD7710M1Z8',
    state: 'Telangana',
    pincode: '500014',
    kind: 'DROP',
    contactName: 'Srinivas Rao',
    contactPhone: '+919000030005',
    hours: '08:00–21:00',
  },
  {
    name: 'Coimbatore Depot',
    city: 'Coimbatore',
    line1: 'SF 88, SIDCO Kurichi',
    consigneeName: 'Vasudha Agro Foods Pvt Ltd',
    gstin: '33AAECV4821K1Z2',
    state: 'Tamil Nadu',
    pincode: '641021',
    kind: 'DROP',
    contactName: 'Karthikeyan',
    contactPhone: '+919000030006',
    hours: '08:00–18:00',
  },
] as const;

/** Lanes: addresses, truck type, the usual freight per booking (contract rates are set around it), approved carriers, transit time and a midway town. */
export const LANES = {
  'CHE-BLR': {
    from: 'Sriperumbudur Plant',
    to: 'Whitefield DC',
    origin: 'Chennai',
    destination: 'Bengaluru',
    truckType: '32ft MXL',
    budget: 45000,
    carriers: ['thirumala', 'godavari', 'nilgiri', 'shivam'],
    transitH: 9,
    midway: 'Krishnagiri',
  },
  'MUM-PUN': {
    from: 'Bhiwandi Warehouse',
    to: 'Hinjewadi DC',
    origin: 'Mumbai',
    destination: 'Pune',
    truckType: '32ft SXL',
    budget: 16000,
    carriers: ['konkan', 'shivam'],
    transitH: 5,
    midway: 'Lonavala',
  },
  'CHE-HYD': {
    from: 'Sriperumbudur Plant',
    to: 'Kompally DC',
    origin: 'Chennai',
    destination: 'Hyderabad',
    truckType: '32ft SXL',
    budget: 52000,
    carriers: ['thirumala', 'godavari', 'shivam'],
    transitH: 14,
    midway: 'Nellore',
  },
  'BLR-CBE': {
    from: 'Whitefield DC',
    to: 'Coimbatore Depot',
    origin: 'Bengaluru',
    destination: 'Coimbatore',
    truckType: '19ft',
    budget: 21000,
    carriers: ['nilgiri', 'thirumala'],
    transitH: 8,
    midway: 'Salem',
  },
} as const;
export type LaneKey = keyof typeof LANES;

/** How far each trip goes. Stages in order; a trip stops after its `until` stage. */
export const STAGES = [
  'requested',
  'quoted',
  'awarded',
  'truck',
  'transit',
  'delivered',
  'pod',
  'invoiced',
  'closed',
] as const;
export type Stage = (typeof STAGES)[number];

export type When = { daysAgo: number; at: string } | { hoursAgo: number };

export interface TripSpec {
  lane: LaneKey;
  booked: When;
  by: UserKey;
  material: string;
  tonnes: number;
  /** Packages loaded: the booking's package quantity, and the good plus damaged count at delivery. */
  units: number;
  reference?: string;
  /**
   * How the offers go, in the order the system offers the load (cheapest contract rate first):
   * 'pass' = the offered carrier passes, 'noanswer' = it misses the response time, 'accept' = it accepts,
   * 'rejected' = treated as a pass (there is no shipper approval any more). Empty = the first carrier is still deciding.
   */
  offers: ('pass' | 'noanswer' | 'accept' | 'rejected')[];
  /** Unused: carrier acceptance awards the trip directly. */
  approveBy?: UserKey;
  until: Stage;
  /** Hours later than promised. */
  lateH?: number;
  exception?: {
    kind: 'BREAKDOWN' | 'ACCIDENT' | 'DELAY' | 'OTHER';
    description: string;
    fix?: {
      fix: 'SWAP' | 'WAIT' | 'REPAIR' | 'TRANSHIP';
      label: string;
      extraCost: number;
      payer: 'CARRIER' | 'SHIPPER';
      delayH: number;
    };
    /** Shipper-paid fix: left waiting for a decision (trip on hold). */
    pending?: boolean;
  };
  damaged?: number;
  podRemarks?: string;
  claim?: {
    by?: UserKey;
    kind: 'DAMAGE' | 'SHORTAGE';
    qty: number;
    unitValue: number;
    description: string;
    accept?: boolean;
  };
  detention?: number;
  /** Carrier bills a different freight amount (e.g. to be queried). */
  invoiceFreight?: number;
  /** Shipper queries the invoice and the trip waits for a corrected one. */
  query?: string;
  pay?: 'UPI' | 'BANK';
  cancel?: {
    reason: 'ORDER_CANCELLED' | 'WRONG_DETAILS' | 'OTHER_MODE' | 'NO_SUITABLE_QUOTE' | 'OTHER';
    note: string;
    afterH: number;
  };
}

const m = {
  atta: 'Wheat atta',
  rice: 'Sona masoori rice',
  spices: 'Spice powders',
  snacks: 'Namkeen snacks',
  oil: 'Groundnut oil',
  biscuits: 'Biscuits',
};

/** How each demo material is packed (the booking's package unit). */
export const PACK_UNIT: Record<string, string> = {
  [m.atta]: 'Bags',
  [m.rice]: 'Bags',
  [m.spices]: 'Cartons',
  [m.snacks]: 'Cartons',
  [m.oil]: 'Cases',
  [m.biscuits]: 'Cartons',
};

export const TRIPS: TripSpec[] = [
  // ---------- History: delivered, billed and paid ----------
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 85, at: '09:40' },
    by: 'arjun',
    material: m.atta,
    tonnes: 16,
    units: 640,
    reference: 'PO-VAF-10412',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'closed',
    pay: 'UPI',
  },
  {
    lane: 'MUM-PUN',
    booked: { daysAgo: 81, at: '10:15' },
    by: 'arjun',
    material: m.spices,
    tonnes: 7.5,
    units: 900,
    reference: 'PO-VAF-10437',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'closed',
    pay: 'BANK',
  },
  {
    lane: 'CHE-HYD',
    booked: { daysAgo: 77, at: '11:05' },
    by: 'arjun',
    material: m.rice,
    tonnes: 18,
    units: 690,
    reference: 'PO-VAF-10458',
    offers: ['pass', 'accept'],
    approveBy: 'lakshmi',
    until: 'closed',
    lateH: 5,
    pay: 'BANK',
  },
  {
    lane: 'BLR-CBE',
    booked: { daysAgo: 72, at: '10:30' },
    by: 'arjun',
    material: m.snacks,
    tonnes: 6,
    units: 1100,
    reference: 'PO-VAF-10471',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'closed',
    damaged: 8,
    podRemarks: '8 cartons crushed at the bottom of the stack',
    claim: { kind: 'DAMAGE', qty: 8, unitValue: 310, description: 'Crushed cartons, contents spilled', accept: true },
    pay: 'UPI',
  },
  {
    lane: 'MUM-PUN',
    booked: { daysAgo: 68, at: '09:50' },
    by: 'arjun',
    material: m.oil,
    tonnes: 9,
    units: 600,
    reference: 'PO-VAF-10490',
    offers: ['noanswer', 'accept'],
    until: 'closed',
    pay: 'UPI',
  },
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 64, at: '10:20' },
    by: 'arjun',
    material: m.biscuits,
    tonnes: 12,
    units: 1500,
    reference: 'PO-VAF-10512',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'closed',
    exception: {
      kind: 'BREAKDOWN',
      description: 'Clutch plate failure near Vaniyambadi',
      fix: { fix: 'REPAIR', label: 'Mechanic on site, repair on the spot', extraCost: 0, payer: 'CARRIER', delayH: 4 },
    },
    pay: 'BANK',
  },
  {
    lane: 'CHE-HYD',
    booked: { daysAgo: 59, at: '10:50' },
    by: 'lakshmi',
    material: m.atta,
    tonnes: 17,
    units: 680,
    reference: 'PO-VAF-10533',
    offers: ['rejected', 'accept'],

    approveBy: 'lakshmi',
    until: 'closed',
    pay: 'BANK',
  },
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 55, at: '10:00' },
    by: 'arjun',
    material: m.rice,
    tonnes: 15,
    units: 575,
    reference: 'PO-VAF-10551',
    offers: ['pass', 'accept'],
    approveBy: 'lakshmi',
    until: 'closed',
    detention: 1500,
    pay: 'UPI',
  },
  {
    lane: 'BLR-CBE',
    booked: { daysAgo: 50, at: '11:30' },
    by: 'arjun',
    material: m.spices,
    tonnes: 5,
    units: 700,
    reference: 'PO-VAF-10570',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'closed',
    pay: 'UPI',
  },
  {
    lane: 'MUM-PUN',
    booked: { daysAgo: 46, at: '09:45' },
    by: 'arjun',
    material: m.snacks,
    tonnes: 6.5,
    units: 1200,
    reference: 'PO-VAF-10588',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'closed',
    pay: 'BANK',
  },
  {
    lane: 'CHE-HYD',
    booked: { daysAgo: 41, at: '10:10' },
    by: 'arjun',
    material: m.oil,
    tonnes: 16,
    units: 1050,
    reference: 'PO-VAF-10604',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'closed',
    lateH: 9,
    pay: 'BANK',
  },
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 36, at: '10:40' },
    by: 'arjun',
    material: m.atta,
    tonnes: 16,
    units: 640,
    reference: 'PO-VAF-10627',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'closed',
    damaged: 12,
    podRemarks: '12 bags short against the LR',
    claim: { kind: 'SHORTAGE', qty: 12, unitValue: 1450, description: '12 bags short at unloading', accept: false },
    pay: 'BANK',
  },
  {
    lane: 'BLR-CBE',
    booked: { daysAgo: 29, at: '10:05' },
    by: 'arjun',
    material: m.biscuits,
    tonnes: 7,
    units: 900,
    reference: 'PO-VAF-10649',
    offers: ['pass', 'accept'],
    approveBy: 'deepa',
    until: 'closed',
    pay: 'UPI',
  },
  {
    lane: 'MUM-PUN',
    booked: { daysAgo: 22, at: '09:55' },
    by: 'arjun',
    material: m.atta,
    tonnes: 10,
    units: 400,
    reference: 'PO-VAF-10668',
    offers: ['accept'],
    until: 'closed',
    pay: 'UPI',
  },
  {
    lane: 'CHE-HYD',
    booked: { daysAgo: 16, at: '10:25' },
    by: 'arjun',
    material: m.snacks,
    tonnes: 12,
    units: 2000,
    reference: 'PO-VAF-10690',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'closed',
    pay: 'BANK',
  },
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 12, at: '10:15' },
    by: 'arjun',
    material: m.spices,
    tonnes: 9,
    units: 1100,
    reference: 'PO-VAF-10712',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'closed',
    pay: 'UPI',
  },

  // ---------- Cancelled ----------
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 20, at: '10:00' },
    by: 'arjun',
    material: m.rice,
    tonnes: 14,
    units: 540,
    reference: 'PO-VAF-10675',
    offers: [],
    until: 'quoted',
    cancel: { reason: 'ORDER_CANCELLED', note: 'Distributor put the order on hold.', afterH: 1.5 },
  },
  {
    lane: 'MUM-PUN',
    booked: { daysAgo: 14, at: '11:20' },
    by: 'arjun',
    material: m.oil,
    tonnes: 8,
    units: 530,
    reference: 'PO-VAF-10701',
    offers: ['accept'],
    until: 'awarded',
    cancel: { reason: 'WRONG_DETAILS', note: 'Booked to the wrong drop point; rebooked.', afterH: 3 },
  },

  // ---------- Open work: billing ----------
  {
    lane: 'CHE-HYD',
    booked: { daysAgo: 9, at: '10:30' },
    by: 'arjun',
    material: m.rice,
    tonnes: 18,
    units: 690,
    reference: 'PO-VAF-10725',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'invoiced',
  },
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 8, at: '11:00' },
    by: 'arjun',
    material: m.atta,
    tonnes: 16,
    units: 640,
    reference: 'PO-VAF-10731',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'invoiced',
    lateH: 3,
    detention: 2500,
  },
  {
    lane: 'BLR-CBE',
    booked: { daysAgo: 7, at: '09:40' },
    by: 'arjun',
    material: m.snacks,
    tonnes: 6,
    units: 1100,
    reference: 'PO-VAF-10738',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'invoiced',
    invoiceFreight: 22000,
    query: 'Freight should be the agreed contract rate, not ₹22,000.',
  },
  {
    lane: 'MUM-PUN',
    booked: { daysAgo: 5, at: '10:10' },
    by: 'arjun',
    material: m.spices,
    tonnes: 7,
    units: 850,
    reference: 'PO-VAF-10744',
    offers: ['accept'],
    until: 'pod',
  },
  {
    lane: 'CHE-BLR',
    booked: { daysAgo: 3, at: '10:20' },
    by: 'arjun',
    material: m.biscuits,
    tonnes: 12,
    units: 1500,
    reference: 'PO-VAF-10752',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'delivered',
    damaged: 14,
    podRemarks: '14 cartons wet, rain through a torn tarpaulin',
    claim: { by: 'arjun', kind: 'DAMAGE', qty: 14, unitValue: 420, description: 'Water-damaged cartons, not saleable' },
  },

  // ---------- Open work: on the road ----------
  {
    lane: 'CHE-HYD',
    booked: { hoursAgo: 30 },
    by: 'arjun',
    material: m.oil,
    tonnes: 16,
    units: 1050,
    reference: 'PO-VAF-10760',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'transit',
    exception: {
      kind: 'DELAY',
      description: 'Slow traffic at the Gudur toll plaza',
      fix: { fix: 'WAIT', label: 'Running about 3 hours late', extraCost: 0, payer: 'CARRIER', delayH: 3 },
    },
  },
  {
    lane: 'CHE-BLR',
    booked: { hoursAgo: 26 },
    by: 'arjun',
    material: m.rice,
    tonnes: 15,
    units: 575,
    reference: 'PO-VAF-10763',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'transit',
  },
  {
    lane: 'BLR-CBE',
    booked: { hoursAgo: 27 },
    by: 'arjun',
    material: m.biscuits,
    tonnes: 7,
    units: 900,
    reference: 'PO-VAF-10765',
    offers: ['accept'],
    approveBy: 'deepa',
    until: 'transit',
    exception: {
      kind: 'BREAKDOWN',
      description: 'Gearbox failure on NH 544 near Dharmapuri',
      pending: true,
      fix: {
        fix: 'SWAP',
        label: 'Send a replacement 19ft truck from Salem and transfer the load',
        extraCost: 4500,
        payer: 'SHIPPER',
        delayH: 6,
      },
    },
  },
  {
    lane: 'MUM-PUN',
    booked: { hoursAgo: 7 },
    by: 'arjun',
    material: m.atta,
    tonnes: 10,
    units: 400,
    reference: 'PO-VAF-10768',
    offers: ['accept'],
    until: 'truck',
  },

  // ---------- Open work: booking and quotes ----------
  {
    lane: 'CHE-HYD',
    booked: { hoursAgo: 3.5 },
    by: 'arjun',
    material: m.atta,
    tonnes: 17,
    units: 680,
    reference: 'PO-VAF-10771',
    offers: ['accept'],
    approveBy: 'lakshmi',
    until: 'awarded',
  },
  {
    lane: 'CHE-HYD',
    booked: { hoursAgo: 2.5 },
    by: 'arjun',
    material: m.spices,
    tonnes: 11,
    units: 1300,
    reference: 'PO-VAF-10773',
    offers: ['pass', 'accept'],
    until: 'quoted',
  },
  {
    lane: 'CHE-BLR',
    booked: { hoursAgo: 5 },
    by: 'arjun',
    material: m.snacks,
    tonnes: 8,
    units: 1400,
    reference: 'PO-VAF-10775',
    offers: ['pass', 'noanswer', 'pass', 'pass'],
    until: 'quoted',
  },
  {
    lane: 'BLR-CBE',
    booked: { hoursAgo: 0.5 },
    by: 'arjun',
    material: m.oil,
    tonnes: 6,
    units: 400,
    reference: 'PO-VAF-10777',
    offers: [],
    until: 'requested',
  },
];
