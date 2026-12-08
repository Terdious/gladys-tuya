// Ported from server/services/tuya/lib/device/tuya.convertFeature.js.
//
// The feature external id is built with the SDK external-ids factory instead
// of the hand-built `tuya:<id>:<code>` of the core; the core-side selector
// generation (addSelector) is left to Gladys.

import {
  createLogger,
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

import { getFeatureMapping, getIgnoredCloudCodes, normalizeCode } from '../mappings/index.js';
import { buildFeatureSelector } from '../utils/tuya.selector.js';
import {
  buildAcSupportedOptions,
  buildCameraMoveSupportedOptions,
  buildPilotWireSupportedOptions,
} from './tuya.deviceMapping.js';
import { translateFeatureName } from '../../i18n/translateFeatureName.js';

const logger = createLogger({ name: 'tuya' });

// AC feature types introduced in Gladys core 4.84.2 (older cores reject them).
const AC_FIRST_CLASS_TYPES = [
  DEVICE_FEATURE_TYPES.AIR_CONDITIONING.FAN_SPEED,
  DEVICE_FEATURE_TYPES.AIR_CONDITIONING.SWING_HORIZONTAL,
  DEVICE_FEATURE_TYPES.AIR_CONDITIONING.SWING_VERTICAL,
];

// Fallback label of an enum value the mapping did not curate: "level_2" ->
// "Level 2", "low" -> "Low", "1h" -> "1h". Only a display label: the value
// sent to the device stays the raw string.
const humanizeEnumValue = (value) => {
  const text = String(value).replace(/_/g, ' ').trim();
  return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : String(value);
};

// The temperature codes whose feature unit follows the device's own display
// unit (temp_unit_convert / unit shadow property, see convertDevice).
const TEMPERATURE_CODES = new Set(['temp_set', 'temp_current', 'va_temperature']);

// Every discovery re-converts every device: warn once per unknown code per
// process instead of re-printing the same 60-line wall on each scan.
const warnedUnmanagedCodes = new Set();

/**
 * @description The unit a temperature code is really expressed in (issue #52).
 * `temp_unit_convert` is only the unit the device panel displays: a device
 * that also exposes `<code>_f` keeps `<code>` in Celsius whatever the panel
 * shows. Without that twin, the panel unit is kept (models with a single DP
 * that follows the panel), then the mapping default. The spec `unit` is not
 * used: it is declared once per product and cannot follow a runtime switch.
 * @param {string} codeLower - The normalized Tuya code.
 * @param {object} context - `mappingUnit`, `temperatureUnit`, `deviceCodes`.
 * @returns {string} A Gladys temperature unit.
 * @example
 * resolveTemperatureUnit('temp_current', { mappingUnit: 'celsius', deviceCodes });
 */
const resolveTemperatureUnit = (codeLower, context) => {
  const { mappingUnit, temperatureUnit, deviceCodes } = context;
  if (deviceCodes instanceof Set && deviceCodes.has(`${codeLower}_f`)) {
    return DEVICE_FEATURE_UNITS.CELSIUS;
  }
  return temperatureUnit || mappingUnit;
};

/**
 * @description Transforms Tuya feature as Gladys feature.
 * @param {object} tuyaFunctions - Functions from Tuya.
 * @param {object} ids - Device external ids factory (gladys.externalIds result).
 * @param {object} options - Mapping options.
 * @returns {object} Gladys feature or undefined.
 * @example
 * convertFeature({ code: 'switch', values: '{}', readOnly: false }, ids, { deviceType: 'smart-socket' });
 */
export function convertFeature(tuyaFunctions, ids, options = {}) {
  const { code, values, readOnly } = tuyaFunctions;
  const {
    deviceType,
    ignoredCloudCodes,
    deviceSelector,
    temperatureUnit,
    productId,
    // Whether the running Gladys core (>= 4.84.2) accepts the DOORBELL category
    // and the AC fan-speed / swing types. Defaults to true (the current core);
    // index.js passes the value it detects from gladys.getStatus() so an older
    // core gets the downgraded mapping below instead of a rejected discovery.
    coreSupportsFirstClassTypes = true,
    // Same idea, for the TEXT/SELECT dynamic-select type (core >= 4.86.1): a
    // feature mapped to it is skipped entirely on an older core instead of
    // rejecting the whole discovery (there is no older-core equivalent to
    // downgrade to, unlike the doorbell/AC types above).
    coreSupportsTextSelect = true,
    // Language of the auto-generated `name`/`supported_options[].label`
    // strings (`feature_names` config option, issue #41): 'en' (default,
    // matches every mapping's own strings — a no-op lookup) or 'fr'
    // (translated through src/i18n/featureNames.fr.js, a closed dictionary
    // that leaves an unknown string untouched). Applied at the very end,
    // after every source of name/label below (mapping, AC/pilot-wire
    // vocabulary, doorbell downgrade) has had its say — one choke point
    // instead of translating each source separately.
    featureNamesLang = 'en',
    // Every code the device exposes (normalized). A mapping entry declaring
    // `duplicateOf` is a second copy of another DP (the wsdcg sensors report
    // the temperature as both `va_temperature` and `temp_current`): it only
    // becomes a feature when the device does NOT expose the primary code.
    deviceCodes,
    // Optional collector filled with what happened to each code, so the caller
    // can log a per-device discovery summary (mapped / ignored / unmanaged).
    // This is what makes an unsupported device reportable by a user: the
    // per-code warning below is deduplicated for the whole process lifetime.
    report,
    // Optional collector receiving the spec scale of each temperature code
    // ({ temp_current: 0 }); convertDevice persists it as a device param.
    temperatureScales,
    // Optional collector receiving the declared range of each AC enum code
    // ({ mode: ['COOL', ...] }); convertDevice persists it as a device param.
    acEnumRanges,
  } = options;
  const collect = (bucket, value) => {
    if (report && Array.isArray(report[bucket])) {
      report[bucket].push(value);
    }
  };

  const codeLower = normalizeCode(code);
  const ignoredCodes = Array.isArray(ignoredCloudCodes)
    ? ignoredCloudCodes
    : getIgnoredCloudCodes(deviceType, productId);
  if (codeLower && ignoredCodes.includes(codeLower)) {
    collect('ignored', codeLower);
    return undefined;
  }

  const mappingEntry = getFeatureMapping(code, deviceType, productId);
  if (!mappingEntry) {
    collect('unmanaged', codeLower || String(code));
    if (!warnedUnmanagedCodes.has(codeLower)) {
      warnedUnmanagedCodes.add(codeLower);
      logger.warn(`Tuya function with "${code}" code is not managed`);
    } else {
      logger.debug(`Tuya function with "${code}" code is not managed`);
    }
    return undefined;
  }
  if (
    mappingEntry.duplicateOf &&
    deviceCodes instanceof Set &&
    deviceCodes.has(normalizeCode(mappingEntry.duplicateOf))
  ) {
    collect('ignored', `${codeLower} (same DP as ${mappingEntry.duplicateOf})`);
    return undefined;
  }
  // tuyaEnum/selectOptions/selectOptionsFromRange/selectLabels/
  // fullLifeSeconds/percentRemaining/jsonValueKey/duplicateOf/litersPerMinute/
  // coverCommands/booleanState/changesOnly are mapping-only metadata
  // (per-variant mode vocabulary, TEXT/SELECT option list or how to build it,
  // the MAINTENANCE.LIFE_REMAINING full-life reference, the primary code of a
  // duplicate DP, the publish-on-change flag — all consumed by the conversion
  // or the read/write pipeline, not the feature itself); they must not leak
  // onto the persisted feature.
  const {
    tuyaEnum: _tuyaEnum,
    selectOptions: _selectOptions,
    selectOptionsFromRange: _selectOptionsFromRange,
    selectLabels: _selectLabels,
    fullLifeSeconds: _fullLifeSeconds,
    jsonValueKey: _jsonValueKey,
    duplicateOf: _duplicateOf,
    percentRemaining: _percentRemaining,
    litersPerMinute: _litersPerMinute,
    coverCommands: _coverCommands,
    booleanState: _booleanState,
    changesOnly: _changesOnly,
    ...featuresCategoryAndType
  } = mappingEntry;

  // Graceful degradation for a Gladys core older than 4.84.2, which knows
  // neither the DOORBELL category nor the AC fan-speed / swing types. The core
  // discovery validator rejects the WHOLE device list on a single unknown
  // category/type, so we must not publish them there: downgrade the doorbell
  // ring to a BUTTON click (its pre-4.84.2 mapping) and skip the AC fan/swing
  // features entirely. On a supported core, nothing changes.
  let downgradeSupportedOptions = null;
  if (!coreSupportsFirstClassTypes) {
    if (featuresCategoryAndType.category === DEVICE_FEATURE_CATEGORIES.DOORBELL) {
      featuresCategoryAndType.category = DEVICE_FEATURE_CATEGORIES.BUTTON;
      featuresCategoryAndType.type = DEVICE_FEATURE_TYPES.BUTTON.CLICK;
      // The button only ever reports the ring: expose that single option so the
      // scene value selector shows "Ring", not the full generic button list.
      downgradeSupportedOptions = [{ value: 1, label: 'Ring', sort_order: 0 }];
    } else if (
      (featuresCategoryAndType.category === DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING &&
        AC_FIRST_CLASS_TYPES.includes(featuresCategoryAndType.type)) ||
      // The WATER_VALVE category appeared in Gladys 4.84.1.
      featuresCategoryAndType.category === DEVICE_FEATURE_CATEGORIES.WATER_VALVE
    ) {
      collect('ignored', `${codeLower} (needs Gladys >= 4.84.2)`);
      return undefined;
    }
  }
  // Same rejection risk for TEXT/SELECT (core >= 4.86.1): there is no older
  // mapping to downgrade to (unlike doorbell/AC), so the feature is skipped
  // outright rather than published unsupported.
  if (
    !coreSupportsTextSelect &&
    ((featuresCategoryAndType.category === DEVICE_FEATURE_CATEGORIES.TEXT &&
      featuresCategoryAndType.type === DEVICE_FEATURE_TYPES.TEXT.SELECT) ||
      // The camera PTZ `move` type appeared in Gladys 4.86.0.
      (featuresCategoryAndType.category === DEVICE_FEATURE_CATEGORIES.CAMERA &&
        featuresCategoryAndType.type === DEVICE_FEATURE_TYPES.CAMERA.MOVE))
  ) {
    collect('ignored', `${codeLower} (needs Gladys >= 4.86.1)`);
    return undefined;
  }

  let valuesObject = {};
  if (values && typeof values === 'object') {
    valuesObject = values;
  } else if (typeof values === 'string') {
    try {
      valuesObject = JSON.parse(values);
    } catch {
      logger.error(
        `Tuya function as unmappable "${values}" values on "${featuresCategoryAndType.category}/${featuresCategoryAndType.type}" type with "${code}" code`,
      );
    }
  }

  const feature = {
    external_id: ids.feature(code),
    // Scope the selector to the device so two devices exposing a feature with
    // the same code/name do not collide on a globally-unique selector (the
    // core rejects duplicates). When no device selector is provided, let the
    // core derive it from the name (legacy behaviour).
    ...(deviceSelector ? { selector: buildFeatureSelector(deviceSelector, code) } : {}),
    read_only: readOnly,
    has_feedback: false,
    min: 0,
    max: 1,
    ...featuresCategoryAndType,
  };
  // Display name priority: a curated mapping name wins so device-type mappings
  // can fix Tuya typos (e.g. code "energy_forword_a" -> name "Forward energy A").
  // Otherwise the Tuya code is used as the display name, preserving the existing
  // behaviour for device types without curated names. (`code` is always defined
  // here: an empty code is rejected earlier by getFeatureMapping.)
  feature.name = featuresCategoryAndType.name || code;
  if (typeof valuesObject.min === 'number') {
    feature.min = valuesObject.min;
  }
  if (typeof valuesObject.max === 'number') {
    feature.max = valuesObject.max;
  }
  if ('scale' in valuesObject) {
    feature.scale = valuesObject.scale;
    if (
      temperatureScales &&
      TEMPERATURE_CODES.has(codeLower) &&
      Number.isInteger(Number(valuesObject.scale))
    ) {
      temperatureScales[codeLower] = Number(valuesObject.scale);
    }
  }
  if (TEMPERATURE_CODES.has(codeLower) && feature.unit !== undefined) {
    feature.unit = resolveTemperatureUnit(codeLower, {
      mappingUnit: feature.unit,
      temperatureUnit,
      deviceCodes,
    });
  }

  // Scaled target temperatures declare their bounds in device units (an AC
  // spec with min 160 / max 880 and scale 1 means 16..88 degrees): bring the
  // Gladys min/max back to real degrees, like the value transforms do.
  const isScaledTargetTemperature =
    (feature.category === DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING &&
      feature.type === DEVICE_FEATURE_TYPES.AIR_CONDITIONING.TARGET_TEMPERATURE) ||
    (feature.category === DEVICE_FEATURE_CATEGORIES.THERMOSTAT &&
      feature.type === DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE);
  if (feature.scale !== undefined && isScaledTargetTemperature) {
    const divider = 10 ** feature.scale;
    feature.min /= divider;
    feature.max /= divider;
  }
  // A writable feature reports its state back after a command — unless the
  // mapping already says otherwise (e.g. a write-only command DP that never
  // appears in a status read, like the vacuum's power_go).
  if (feature.read_only === false && featuresCategoryAndType.has_feedback === undefined) {
    feature.has_feedback = true;
  }
  if (
    feature.category === DEVICE_FEATURE_CATEGORIES.HEATER &&
    feature.type === DEVICE_FEATURE_TYPES.HEATER.PILOT_WIRE_MODE
  ) {
    // Restrict UI mode choices to what this device really supports: the spec
    // enum range intersected with the device vocabulary (variants may lack
    // Off/Thermostat — writing them is rejected anyway).
    feature.supported_options = buildPilotWireSupportedOptions(mappingEntry, valuesObject.range);
  }
  if (
    feature.category === DEVICE_FEATURE_CATEGORIES.CAMERA &&
    feature.type === DEVICE_FEATURE_TYPES.CAMERA.MOVE
  ) {
    // PTZ (issue #26): the pan/tilt moves the declared ptz_control range allows.
    feature.supported_options = buildCameraMoveSupportedOptions(valuesObject.range);
  }
  if (feature.category === DEVICE_FEATURE_CATEGORIES.AIR_CONDITIONING) {
    // Same restriction for the AC enums (mode / fan speed / swings): models
    // vary a lot (cold-only units, no quiet/turbo...), the spec range is the
    // per-device truth. Null for non-enum types (binary, target temperature).
    const acSupportedOptions = buildAcSupportedOptions(feature.type, valuesObject.range);
    if (acSupportedOptions) {
      feature.supported_options = acSupportedOptions;
      if (acEnumRanges && Array.isArray(valuesObject.range) && valuesObject.range.length > 0) {
        acEnumRanges[codeLower] = valuesObject.range.map(String);
      }
    }
  }
  if (
    feature.category === DEVICE_FEATURE_CATEGORIES.TEXT &&
    feature.type === DEVICE_FEATURE_TYPES.TEXT.SELECT &&
    Array.isArray(mappingEntry.selectOptions)
  ) {
    // TEXT/SELECT has no fixed vocabulary of its own (unlike PILOT_WIRE_MODE
    // or the AC enums above): the mapping's selectOptions ARE the complete,
    // per-device option list — Tuya's raw string values, with the labels the
    // device-type mapping curated for them.
    feature.supported_options = mappingEntry.selectOptions.map((option, index) => ({
      value: option.value,
      label: option.label,
      sort_order: index,
    }));
  } else if (
    feature.category === DEVICE_FEATURE_CATEGORIES.TEXT &&
    feature.type === DEVICE_FEATURE_TYPES.TEXT.SELECT &&
    mappingEntry.selectOptionsFromRange === true
  ) {
    // A Tuya enum whose vocabulary differs from one product to the next
    // (fan speeds, timers, modes): the options are the strings the device
    // itself declares, in its order. The Gladys value IS that raw string, so
    // a write sends back exactly what the device expects — no shared
    // vocabulary to guess. Without a declared range there is nothing to
    // offer: the feature is left out rather than published empty.
    const range = Array.isArray(valuesObject.range) ? valuesObject.range.map(String) : [];
    if (range.length === 0) {
      collect('ignored', `${codeLower} (no declared enum range)`);
      return undefined;
    }
    const labels = mappingEntry.selectLabels || {};
    feature.supported_options = range.map((value, index) => ({
      value,
      label: labels[value] || humanizeEnumValue(value),
      sort_order: index,
    }));
  }
  // A doorbell downgraded to a BUTTON (old core) carries its single "Ring"
  // option so the scene selector stays clean.
  if (downgradeSupportedOptions) {
    feature.supported_options = downgradeSupportedOptions;
  }

  // Translate last, after every source above has produced its final name/
  // labels: a single choke point instead of a translation call in each
  // branch. `en` (the default) short-circuits to the value unchanged.
  feature.name = translateFeatureName(feature.name, featureNamesLang);
  if (Array.isArray(feature.supported_options)) {
    feature.supported_options = feature.supported_options.map((option) => ({
      ...option,
      label: translateFeatureName(option.label, featureNamesLang),
    }));
  }

  collect('mapped', `${codeLower}=${feature.category}/${feature.type}`);
  return feature;
}
