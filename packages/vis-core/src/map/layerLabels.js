/**
 * Feature labels for layers with `shouldHaveLabel`.
 *
 * Not to be confused with base-map labels (town and place names), which follow the
 * base-map descriptor's label policy in baseMapLabels.js.
 */

import { isLayerZeroedBySlider } from "../utils/map";

/** Zoom above which labels show when the layer doesn't set `labelZoomLevel`. */
export const DEFAULT_LABEL_ZOOM_LEVEL = 12;

/** Id of the label layer generated for a layer. */
export const labelLayerId = (layerId) => `${layerId}-label`;

/**
 * Whether the user wants a layer's labels shown, from the "Show labels" toggle.
 * Falls back to `labelsVisibleByDefault`, then to shown.
 *
 * @param {Object} [layerConfig] - The layer's entry in state.layers.
 * @returns {boolean}
 */
export function areLabelsEnabled(layerConfig) {
  return layerConfig?.labelsVisible ?? layerConfig?.labelsVisibleByDefault ?? true;
}

/**
 * Whether a layer gets the "Show labels" toggle in the layer controls.
 *
 * @param {Object} [layerConfig] - The layer's entry in state.layers.
 * @returns {boolean}
 */
export function hasLabelToggle(layerConfig) {
  return Boolean(layerConfig?.shouldHaveLabel) && (layerConfig?.switchableLabels ?? true);
}

/**
 * Finds the labelled layers whose "Show labels" setting changed since the last check.
 *
 * A layer seen for the first time doesn't count as changed, so labels keep appearing on
 * the first zoom as before rather than as soon as a layer is added.
 *
 * @param {Object<string, boolean>} previous - Settings from the last check, by layer id.
 * @param {Object<string, Object>} layers - state.layers.
 * @returns {{ changed: string[], next: Object<string, boolean> }} Changed layer ids, and
 *   the settings to compare against next time.
 */
export function labelToggleChanges(previous, layers) {
  const next = {};
  const changed = [];
  Object.keys(layers ?? {}).forEach((layerId) => {
    if (!layers[layerId]?.shouldHaveLabel) return;
    const enabled = areLabelsEnabled(layers[layerId]);
    next[layerId] = enabled;
    if (layerId in previous && previous[layerId] !== enabled) changed.push(layerId);
  });
  return { changed, next };
}

/**
 * Shows, hides or creates a layer's label layer so it matches the current state.
 *
 * Labels show only when the parent layer isn't hidden, the user hasn't turned them off,
 * and the map is zoomed in past `labelZoomLevel`. The label layer is created the first
 * time it's needed, from the source's features so placement follows their geometry
 * (along lines, at points otherwise). Until the source has features loaded nothing is
 * created, and the next call tries again.
 *
 * Safe to call at any time: on zoom, when the toggle changes, or when the parent
 * layer is shown or hidden.
 *
 * @param {Object} map - MapLibre map.
 * @param {string} layerId - The labelled layer (also its source id).
 * @param {Object} [layerConfig] - The layer's entry in state.layers.
 */
export function syncLabelLayer(map, layerId, layerConfig) {
  if (!map) return;

  const id = labelLayerId(layerId);
  const labelZoomLevel = layerConfig?.labelZoomLevel || DEFAULT_LABEL_ZOOM_LEVEL;
  const parentHidden =
    !!map.getLayer(layerId) && map.getLayoutProperty?.(layerId, "visibility") === "none";

  const shouldShow =
    !parentHidden && areLabelsEnabled(layerConfig) && map.getZoom() > labelZoomLevel;

  if (!shouldShow) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
    return;
  }

  if (map.getLayer(id)) {
    map.setLayoutProperty(id, "visibility", "visible");
    return;
  }

  const sourceLayer = layerConfig?.sourceLayer;
  const features = map.querySourceFeatures(layerId, { sourceLayer });
  if (!features || features.length === 0) return;

  const geometryType = features[0].geometry?.type;
  const symbolPlacement =
    geometryType === "LineString" || geometryType === "MultiLineString" ? "line" : "point";
  // Labels follow the opacity slider, so a layer set to 0 gets invisible labels.
  const labelOpacity = isLayerZeroedBySlider(map, layerId) ? 0 : 1;

  map.addLayer({
    id,
    type: "symbol",
    source: layerId,
    "source-layer": sourceLayer,
    layout: {
      "text-field": ["get", "name"],
      "text-size": 14,
      "text-anchor": "center",
      "text-offset": [0, 1.5],
      "text-allow-overlap": false,
      "symbol-placement": symbolPlacement,
      "symbol-spacing": 250,
    },
    paint: {
      "text-color": "#000000",
      "text-halo-color": "#ffffff",
      "text-halo-width": 2.5,
      "text-opacity": layerConfig?.labelNulls
        ? labelOpacity
        : ["case", ["in", ["feature-state", "value"], ["literal", [null]]], 0, labelOpacity],
    },
  });
}
