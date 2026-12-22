// -----------------------------------------------------------------------------
// Device type: SMART METER (bidirectional energy meter, read-only sensors).
//
// Ported from server/services/tuya/lib/mappings/index.js (SMART_METER
// definition) and lib/mappings/cloud/smart-meter.js.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

const SMART_METER_CODES = new Set([
  'total_power',
  'forward_energy_total',
  'voltage_a',
  'current_a',
]);

const cloudMapping = {
  ignoredCodes: [
    'coef_a_reset',
    'coef_b_reset',
    'current_a_calibration',
    'current_b_calibration',
    'direction_a',
    'direction_b',
    'energy_a_calibration_fwd',
    'energy_a_calibration_rev',
    'energy_b_calibration_fwd',
    'energy_b_calibration_rev',
    'freq',
    'freq_calibration',
    'power_a_calibration',
    'power_b_calibration',
    'power_factor',
    'power_factor_b',
    'report_rate_control',
    'tbd',
    'voltage_coef',
  ],
  power_a: {
    name: 'Power A',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
    unit: DEVICE_FEATURE_UNITS.WATT,
  },
  power_b: {
    name: 'Power B',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
    unit: DEVICE_FEATURE_UNITS.WATT,
  },
  total_power: {
    name: 'Total power',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
    unit: DEVICE_FEATURE_UNITS.WATT,
  },
  voltage_a: {
    name: 'Voltage A',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.VOLTAGE,
    unit: DEVICE_FEATURE_UNITS.VOLT,
  },
  current_a: {
    name: 'Current A',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.CURRENT,
    unit: DEVICE_FEATURE_UNITS.MILLI_AMPERE,
  },
  current_b: {
    name: 'Current B',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.CURRENT,
    unit: DEVICE_FEATURE_UNITS.MILLI_AMPERE,
  },
  energy_forword_a: {
    // Tuya code carries a typo ("forword"); kept as the API key but the
    // user-facing name is corrected to "Forward energy A".
    name: 'Forward energy A',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.ENERGY,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  },
  energy_forword_b: {
    // Tuya code carries a typo ("forword"); kept as the API key but the
    // user-facing name is corrected to "Forward energy B".
    name: 'Forward energy B',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.ENERGY,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  },
  forward_energy_total: {
    name: 'Forward energy total',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.ENERGY,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  },
  energy_reverse_a: {
    // Reverse energy = energy injected back to the grid (production), hence
    // the ENERGY_PRODUCTION_SENSOR category rather than ENERGY_SENSOR.
    name: 'Reverse energy A',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.INDEX,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  },
  energy_reserse_b: {
    // Tuya code carries a typo ("reserse"); kept as the API key but the
    // user-facing name is corrected to "Reverse energy B".
    name: 'Reverse energy B',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.INDEX,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  },
  reverse_energy_total: {
    name: 'Reverse energy total',
    category: DEVICE_FEATURE_CATEGORIES.ENERGY_PRODUCTION_SENSOR,
    type: DEVICE_FEATURE_TYPES.ENERGY_PRODUCTION_SENSOR.INDEX,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  },
};

// LAN mapping (ported from lib/mappings/local/smart-meter.js): strict, DPS
// indexes of the bidirectional meter channels.
const localMapping = {
  strict: true,
  ignoredDps: [
    '102',
    '103',
    '104',
    '110',
    '116',
    '117',
    '118',
    '119',
    '120',
    '121',
    '122',
    '123',
    '124',
    '125',
    '126',
    '127',
    '128',
    '129',
  ],
  codeAliases: {},
  dps: {
    power_a: 101,
    power_b: 105,
    energy_forword_a: 106,
    energy_reverse_a: 107,
    energy_forword_b: 108,
    energy_reserse_b: 109,
    voltage_a: 112,
    current_a: 113,
    current_b: 114,
    total_power: 115,
    forward_energy_total: 130,
    reverse_energy_total: 131,
  },
};

// "WiFi Digital Meter" (product djfep9s6s3b2qk89, category `aqcz`, issue #84):
// a single-phase meter without a relay, speaking the smart-socket telemetry
// codes. The categories stay the ones of the global mapping it was discovered
// with (`unknown` type), so the features already created are left untouched.
//
// The mapping declares each scale: the Gladys persistence drops the one read
// at discovery, and the SWITCH/ENERGY default (2) would publish 587 as
// 5.87 kWh instead of 0.587.
const digitalMeterCloudMapping = {
  ignoredCodes: [
    'voltage_coe',
    'electric_coe',
    'power_coe',
    'electricity_coe',
    'test_bit',
    'fault',
    // Not live measures: 6000 W and 1 W reported while the load was 269.1 W.
    'power_effective',
    'power_reactive',
  ],
  add_ele: {
    name: 'Total energy',
    category: DEVICE_FEATURE_CATEGORIES.SWITCH,
    type: DEVICE_FEATURE_TYPES.SWITCH.ENERGY,
    unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
    scale: 3,
  },
  cur_current: {
    name: 'Current',
    category: DEVICE_FEATURE_CATEGORIES.SWITCH,
    type: DEVICE_FEATURE_TYPES.SWITCH.CURRENT,
    unit: DEVICE_FEATURE_UNITS.MILLI_AMPERE,
    scale: 0,
  },
  cur_power: {
    name: 'Active power',
    category: DEVICE_FEATURE_CATEGORIES.SWITCH,
    type: DEVICE_FEATURE_TYPES.SWITCH.POWER,
    unit: DEVICE_FEATURE_UNITS.WATT,
    scale: 1,
  },
  cur_voltage: {
    name: 'Voltage',
    category: DEVICE_FEATURE_CATEGORIES.SWITCH,
    type: DEVICE_FEATURE_TYPES.SWITCH.VOLTAGE,
    unit: DEVICE_FEATURE_UNITS.VOLT,
    scale: 1,
  },
};

// LAN mapping, matched value by value against the cloud reading of the same
// report (52 = power_effective).
const digitalMeterLocalMapping = {
  strict: true,
  ignoredDps: ['52'],
  codeAliases: {},
  dps: {
    add_ele: 17,
    cur_current: 18,
    cur_power: 19,
    cur_voltage: 20,
  },
};

export const smartMeter = {
  DEVICE_TYPE_NAME: 'smart-meter',
  CATEGORIES: new Set(),
  PRODUCT_IDS: new Set(['bbcg1hrkrj5rifsd']),
  KEYWORDS: ['smart meter', 'meter'],
  REQUIRED_CODES: SMART_METER_CODES,
  CLOUD_MAPPINGS: cloudMapping,
  LOCAL_MAPPINGS: localMapping,
  // Per-product variants: a variant mapping fully REPLACES the default one.
  VARIANTS: [
    {
      VARIANT_NAME: 'wifi-digital-meter',
      PRODUCT_IDS: new Set(['djfep9s6s3b2qk89']),
      CLOUD_MAPPINGS: digitalMeterCloudMapping,
      LOCAL_MAPPINGS: digitalMeterLocalMapping,
    },
  ],
};
