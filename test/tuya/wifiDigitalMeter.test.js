import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEVICE_FEATURE_CATEGORIES, DEVICE_FEATURE_TYPES } from '@gladysassistant/integration-sdk';

import { TuyaHandler } from '../../src/tuya/handler.js';
import { convertDevice } from '../../src/tuya/device/tuya.convertDevice.js';
import { getDeviceType, getIgnoredLocalDps, DEVICE_TYPES } from '../../src/tuya/mappings/index.js';
import { DEVICE_PARAM_NAME } from '../../src/tuya/constants.js';
import { createFakeGladys } from '../helpers/fakeGladys.js';

// "WiFi Digital Meter" single-phase meter, from the diagnostic of issue #84.
const value = (code, min, max, scale, unit) => ({
  code,
  accessMode: 'ro',
  typeSpec: { type: 'value', min, max, scale, step: 1, unit },
});
const METER = {
  id: 'meter1',
  name: 'Mesure Puissance',
  product_name: 'WiFi Digital Meter',
  model: 'WiFi Digital Meter',
  product_id: 'djfep9s6s3b2qk89',
  local_key: 'lk',
  online: true,
  specifications: { category: 'aqcz', functions: [], status: [] },
  thing_model: {
    services: [
      {
        properties: [
          value('add_ele', 0, 50000, 3, 'kW·h'),
          value('cur_current', 0, 100000, 0, 'mA'),
          value('cur_power', 0, 800000, 1, 'W'),
          value('cur_voltage', 0, 5000, 1, 'V'),
          value('electric_coe', 0, 1000000, 0, ''),
          value('electricity_coe', 0, 1000000, 0, ''),
          value('power_coe', 0, 1000000, 0, ''),
          value('voltage_coe', 0, 1000000, 0, ''),
          value('power_effective', 10, 200000, 1, 'W'),
          value('power_reactive', 10, 100, 1, 'W'),
          value('test_bit', 0, 5, 0, ''),
          { code: 'fault', accessMode: 'ro', typeSpec: { type: 'bitmap', maxlen: 8 } },
        ],
      },
    ],
  },
};
const CLOUD_VALUES = {
  add_ele: 587,
  cur_current: 1574,
  cur_power: 2691,
  cur_voltage: 2306,
  electric_coe: 0,
  electricity_coe: 0,
  fault: 0,
  power_coe: 0,
  power_effective: 60000,
  power_reactive: 10,
  test_bit: 0,
  voltage_coe: 0,
};
const LAN_DPS = { 17: 587, 18: 1574, 19: 2691, 20: 2306, 52: 60000 };
const EXPECTED = { add_ele: 0.587, cur_current: 1574, cur_power: 269.1, cur_voltage: 230.6 };

// As created in Gladys before the type was known (`unknown`): no DEVICE_TYPE
// param, only the product id; the scale is not persisted either.
const createdDevice = (fake) => {
  const converted = convertDevice(fake, METER);
  return {
    external_id: converted.external_id,
    features: converted.features.map(({ scale: _scale, ...feature }) => feature),
    params: converted.params.filter((p) => p.name !== DEVICE_PARAM_NAME.DEVICE_TYPE),
  };
};
const publishedByCode = (fake) =>
  Object.fromEntries(fake.published.map((p) => [p.featureExternalId.split(':').pop(), p.state]));

test('#84: the WiFi Digital Meter is a smart meter with its four measures', () => {
  assert.equal(getDeviceType(METER), DEVICE_TYPES.SMART_METER);

  const { features } = convertDevice(createFakeGladys(), METER);
  assert.deepEqual(
    features.map((f) => f.external_id.split(':').pop()).sort(),
    Object.keys(EXPECTED).sort(),
  );
  // Same category as before the type was known: re-discovery changes nothing.
  features.forEach((f) => {
    assert.equal(f.category, DEVICE_FEATURE_CATEGORIES.SWITCH);
    assert.equal(f.read_only, true);
  });
  const energy = features.find((f) => f.external_id.endsWith(':add_ele'));
  assert.equal(energy.type, DEVICE_FEATURE_TYPES.SWITCH.ENERGY);
  assert.deepEqual(getIgnoredLocalDps(DEVICE_TYPES.SMART_METER, METER.product_id), ['52']);
});

test('#84: a local poll publishes every measure without calling the cloud', async () => {
  const fake = createFakeGladys();
  const handler = new TuyaHandler(fake);
  handler.config = { localMode: true };
  const device = createdDevice(fake);
  const lan = {
    [DEVICE_PARAM_NAME.IP_ADDRESS]: '192.168.1.50',
    [DEVICE_PARAM_NAME.LOCAL_KEY]: 'lk',
    [DEVICE_PARAM_NAME.PROTOCOL_VERSION]: '3.4',
  };
  device.params = [
    ...device.params.filter((p) => !(p.name in lan)),
    ...Object.entries(lan).map(([name, v]) => ({ name, value: v })),
  ];
  handler.localRead = async () => ({ dps: LAN_DPS });
  let cloudCalls = 0;
  handler.connector = {
    request: async () => {
      cloudCalls += 1;
      return { success: true, result: [] };
    },
  };

  await handler.poll(device);

  assert.deepEqual(publishedByCode(fake), EXPECTED);
  assert.equal(cloudCalls, 0);
});

test('#84: the cloud poll publishes the same values, even without the stored scale', async () => {
  const fake = createFakeGladys();
  const handler = new TuyaHandler(fake);
  const list = Object.entries(CLOUD_VALUES).map(([code, v]) => ({ code, value: v }));
  handler.connector = {
    request: async ({ path }) => ({
      success: true,
      result: path.includes('/shadow/properties') ? { properties: list } : list,
    }),
  };

  await handler.poll(createdDevice(fake));

  assert.deepEqual(publishedByCode(fake), EXPECTED);
});
