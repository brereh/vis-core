import { roundToSignificantFigures } from "./math";
import { getHoverLayerSpecs } from "../map/hoverStyle";
import chroma from "chroma-js";
import { 
  jenksBreaks, 
  standardDeviationBreaks, 
  headTailBreaks
} from './classificationMethods';

export const TOWN_CITY_LABEL_LAYER_IDS = [
  "place_town",
  "place_city",
  "place_capital",
  "place_city_large",
  "place_village",
  "place_suburb",
  "place_other",
  "place_state",
  "place_country_other",
  "place_country_minor",
  "place_country_major",
];

export const GEOAPIFY_TOWN_CITY_LABEL_LAYER_IDS = TOWN_CITY_LABEL_LAYER_IDS;

/**
 * Checks whether a layer is a base map town, city, or place label symbol layer.
 *
 * @param {Object} layer - A MapLibre layer object.
 * @returns {boolean}
 */
const hasBaseSource = (layer, baseSourceIds) => {
  if (!baseSourceIds || !layer?.source) return true;
  return baseSourceIds.has(layer.source);
};

export const isBasePlaceLabelLayer = (layer, baseSourceIds = null) => {
  if (!layer?.id || layer.type !== "symbol") return false;
  if (!hasBaseSource(layer, baseSourceIds)) return false;
  if (TOWN_CITY_LABEL_LAYER_IDS.includes(layer.id)) return true;
  if (layer.id.startsWith("place_") || layer.id.startsWith("place-")) return true;
  return false;
};

/**
 * Keeps Geoapify and OpenFreeMap town and city labels above application information layers.
 *
 * Safe for other map styles because absent layer IDs are ignored.
 *
 * @param {maplibregl.Map} map - MapLibre map instance.
 */
export function moveTownCityLabelsToTop(map, baseSourceIds = null) {
  if (!map?.getLayer || !map?.moveLayer) return;

  TOWN_CITY_LABEL_LAYER_IDS.forEach((layerId) => {
    const layer = map.getLayer(layerId);
    if (
      layer &&
      isBasePlaceLabelLayer(
        {
          id: layer.id ?? layerId,
          type: layer.type ?? "symbol",
          source: layer.source,
        },
        baseSourceIds
      )
    ) {
      map.moveLayer(layerId);
    }
  });

  const style = map.getStyle?.();
  if (style?.layers) {
    style.layers.forEach((layer) => {
      if (
        layer.type === "symbol" &&
        isBasePlaceLabelLayer(layer, baseSourceIds) &&
        !TOWN_CITY_LABEL_LAYER_IDS.includes(layer.id) &&
        map.getLayer(layer.id)
      ) {
        map.moveLayer(layer.id);
      }
    });
  }
}

/**
 * Helper: Extracts the metric definition from the defaultBands.
 * Returns an object that includes values, differenceValues, and colours for the metric,
 * or null if nothing is found.
 *
 * Resolution order:
 *   1. A band entry named after the active display mode (e.g. "pct_difference"). Such an
 *      entry replaces the metric's own definition outright rather than merging into it,
 *      so it must be self-contained. One entry serves every metric in the category, which
 *      suits percentage bands because a percentage change is unitless.
 *   2. An explicit `bandMetricName` override.
 *   3. The metric named by the page's `containsLegendInfo` filter.
 *
 * Mode-specific band entries are optional. Units do not come from here — they are derived
 * from the display mode itself (see `resolveDisplayUnit`) — so a mode works with no
 * `bands.js` entry at all, falling back to a data-driven classification.
 *
 * @param {Array}  defaultBands              - The bands array from defaults.
 * @param {Object} currentPage              - The current app page (used to resolve the page category).
 * @param {Object} queryParams              - The URL query parameters.
 * @param {Object} [options={}]             - Additional options.
 * @param {string} [options.bandMetricName] - Pins the lookup to a specific metric name,
 *                                           bypassing the active filter. If the name
 *                                           resolves it is returned immediately; if it
 *                                           does not match any metric the function falls
 *                                           through to the filter-based path so callers
 *                                           without a matching entry are unaffected.
 * @param {string} [options.displayMode]    - The visualisation's tracked display mode.
 *                                           Callers read this from state via
 *                                           `getVisualisationDisplayMode`; omitting it
 *                                           simply skips the mode-specific band lookup.
 * @returns {Object|null} The metric definition or null.
 */
export const getMetricDefinition = (
  defaultBands,
  currentPage,
  queryParams,
  options = {}
) => {
  const pageCategory = currentPage?.category || currentPage?.pageName;
  const selectedPageBands = defaultBands?.find((band) => band.name === pageCategory);

  // 0. Prefer a band entry named after the active display mode. The mode is passed in
  //    from visualisation state rather than read back out of page config, so bands agree
  //    with the legend and hovertip about which mode is live.
  if (options.displayMode && selectedPageBands) {
    const modeBands = selectedPageBands.metric.find((m) => m.name === options.displayMode);
    if (modeBands) return modeBands;
  }

  // 1. Prefer the explicit bandMetricName override (e.g. TRSE layers that pin
  //    to a fixed metric regardless of the active filter). If it resolves,
  //    return early; if not, fall through so callers without a matching metric
  //    entry are not silently broken.
  if (options.bandMetricName && selectedPageBands) {
    const found = selectedPageBands.metric.find((m) => m.name === options.bandMetricName);
    if (found) return found;
  }

  // 2. Filter-based resolution: derive the metric name from the page filter
  //    whose containsLegendInfo flag is set. This is the original path used
  //    by all layers that do not pin a metric.
  if (currentPage?.config && currentPage.config.filters) {
    const selectedMetricFilter = currentPage.config.filters.find(
      (filter) => filter.containsLegendInfo === true
    );
    const metricName = queryParams[selectedMetricFilter?.paramName]?.value;
    if (selectedPageBands && metricName) {
      return selectedPageBands.metric.find((m) => m.name === metricName) || null;
    }
  }

  return null;
};

/**
 * Builds a stable cache key for a categorical legend value.
 *
 * @param {Object} params - The key parts.
 * @param {string} params.fieldName - The field the category belongs to.
 * @param {string|number|null|undefined} params.value - The category value.
 * @returns {string|null} A normalised cache key, or null if either part is empty.
 */
export const buildCategoricalLegendKey = ({ fieldName, value }) => {
  const normalisedFieldName = String(fieldName ?? "").trim().toLowerCase();
  const normalisedValue = String(value ?? "").trim().toLowerCase();

  if (!normalisedFieldName || !normalisedValue) {
    return null;
  }

  return `${normalisedFieldName}::${normalisedValue}`;
};

/**
 * Sorts categorical bins into a stable order for paint and legend generation.
 *
 * @param {Array<string|number>} bins - The categorical bins to sort.
 * @returns {Array<string|number>} A sorted copy of the bins.
 */
export const sortCategoricalBins = (bins = []) => {
  const safeBins = Array.isArray(bins) ? [...bins] : [];

  if (safeBins.length === 2 && safeBins.includes(0) && safeBins.includes(1)) {
    return [1, 0];
  }

  if (safeBins.every((value) => typeof value === "number")) {
    return safeBins.sort((a, b) => a - b);
  }

  return safeBins.sort((leftValue, rightValue) =>
    String(leftValue).localeCompare(String(rightValue))
  );
};

/**
 * Resolves categorical colours using existing cache entries before assigning new palette values.
 *
 * @param {Object} params - Colour resolution settings.
 * @param {Array<string|number>} [params.bins=[]] - The categorical bins to colour.
 * @param {string[]} [params.colours=[]] - The available palette colours.
 * @param {Object} [params.cache={}] - Existing categorical cache entries.
 * @param {string} [params.fieldName="value"] - The field name used for cache keys.
 * @param {string|null} [params.schemeName=null] - The colour scheme name for new cache entries.
 * @returns {{resolvedBins: Array<string|number>, resolvedColours: string[], newCacheEntries: Object}} The resolved bins, colours, and any new cache entries.
 */
export const resolveCategoricalColours = ({
  bins = [],
  colours = [],
  cache = {},
  fieldName = "value",
  schemeName = null,
}) => {
  const resolvedBins = sortCategoricalBins(bins);
  const resolvedColours = [];
  const newCacheEntries = {};
  const safeFieldName = String(fieldName ?? "").trim() || "value";
  const fallbackColour = colours[colours.length - 1] ?? "#bdbdbd";
  const usedColours = new Set(
    resolvedBins
      .map((bin) =>
        cache?.[
          buildCategoricalLegendKey({
            fieldName: safeFieldName,
            value: bin,
          })
        ]?.colour
      )
      .filter(Boolean)
  );
  let paletteIndex = 0;

  resolvedBins.forEach((bin) => {
    const legendCacheKey = buildCategoricalLegendKey({
      fieldName: safeFieldName,
      value: bin,
    });
    const cachedEntry = legendCacheKey ? cache?.[legendCacheKey] : null;

    if (cachedEntry?.colour) {
      resolvedColours.push(cachedEntry.colour);
      return;
    }

    while (paletteIndex < colours.length && usedColours.has(colours[paletteIndex])) {
      paletteIndex += 1;
    }

    const nextColour = colours[paletteIndex] ?? fallbackColour;
    resolvedColours.push(nextColour);
    usedColours.add(nextColour);
    if (paletteIndex < colours.length) {
      paletteIndex += 1;
    }

    if (!legendCacheKey) {
      return;
    }

    newCacheEntries[legendCacheKey] = {
      label: String(bin ?? "").trim(),
      colour: nextColour,
      fieldName: safeFieldName,
      schemeName,
    };
  });

  return {
    resolvedBins,
    resolvedColours,
    newCacheEntries,
  };
};

/**
 * Returns the opacity property name for a given layer type.
 * @function getOpacityProperty
 * @param {string} layerType - The type of the layer. Expected values are 'line', 'fill', or 'circle'.
 * @returns {string} The corresponding opacity property name.
 * @throws Will throw an error if the layer type is invalid.
 */
export function getOpacityProperty(layerType) {
  let opacityProp;
  switch (layerType) {
    case "line": {
      opacityProp = "line-opacity";
      break;
    }
    case "fill": {
      opacityProp = "fill-opacity";
      break;
    }
    case "circle": {
      opacityProp = "circle-opacity";
      break;
    }
    case "symbol": {
      opacityProp = "icon-opacity";
      break;
    }
    default:
      throw new Error(`Invalid layer type ${layerType}`);
  }
  return opacityProp;
}


/**
 * Retrieves thr line width for givens et of bins
 * @function getWidthProperty
 * @param {string} layerType - The type of the layer. Expected values are 'line'
 * @param {(Array<number|string>)} bins -- breaks used for legend
 * @returns {Aarray} The line width property for mapbox styling
 */

export function getWidthProperty(layerType) {
  // let widthObject = [];
  // for (let i = 0; i < bins.length; i++) {
  //   widthObject.push(bins[i]);
  //   widthObject.push((7.5/bins[bins.length - 1] * bins[i]) + 1);
  // }
  let widthProp;
  switch (layerType) {
    case "line": {
      widthProp = "line-width";
      break;
    }
    case "circle": {
      widthProp = "circle-radius";
      break;
    }
    case "fill":
    case "symbol":
    case "raster":
    case "background": {
      // These layer types do not have a stroke or radius width property.
      break;
    }
    default:
      console.warn(`Unable to get width property name for layerType ${layerType}`);
  }
  return widthProp;
}

export const MAP_CONSTANTS = {
  defaultMinWidth: 1,
  defaultMaxWidth: 8.5,
  defaultWidthFactor: 1,
  defaultOffset: 0.75,

  //circle constants
  defaultMinRadius: 2,
  defaultMaxRadius: 25
}

export const buildLegendRadius = (bins) => {
  const min = MAP_CONSTANTS.defaultMinRadius;
  const max = MAP_CONSTANTS.defaultMaxRadius;
  const minBin = Math.min(...bins);
  const maxBin = Math.max(...bins);

  return bins.map((v) => {
    if (maxBin === minBin) return (min + max) / 2; // all same value
    const t = (v - minBin) / (maxBin - minBin);    // 0..1
    return min + t * (max - min);                  // baseline radius
  });
};

const getBaselineMaxForProp = (paintProp) =>
  paintProp && paintProp.includes("line")
    ? MAP_CONSTANTS.defaultMaxWidth
    : MAP_CONSTANTS.defaultMaxRadius;

export const calculateMaxWidthFactor = (width, paintProp) => {
  if (typeof width !== 'number') {
    throw new Error("Invalid maximum width value");
  }

  const baseline = getBaselineMaxForProp(paintProp);
  return width / baseline;
};

/**
 * Adjusts an existing interpolation array by applying a width factor.
 *
 * This function takes an interpolation array, which is expected to start with the keyword "interpolate",
 * and applies a scaling factor to the width values within the array. The function ensures that the existing
 * interpolation is consistent with a default width before applying the new factor.
 *
 * @param {Array} existingInterpolationArray - The interpolation array to be adjusted. It must start with the
 *                                              keyword "interpolate" and contain width values at specific positions.
 * @param {number} factor - The factor by which to scale the width values in the interpolation array.
 * @returns {Array} A new interpolation array with the width values adjusted by the specified factor.
 * @throws {Error} If the input array is not a valid interpolation expression or if the existing factors
 *                 in the interpolation are inconsistent.
 */
export const applyWidthFactor = (existingInterpolationArray, factor, paintProp, constantOffset) => {
  if (!Array.isArray(existingInterpolationArray) || existingInterpolationArray[0] !== "interpolate") {
    throw new Error("Invalid interpolation expression");
  }

  // Extract the existing width
  const baseline = getBaselineMaxForProp(paintProp);
  const existingMax = existingInterpolationArray[existingInterpolationArray.length - 1];

  // Calculate the existing factoring - this should be relative to the default widths
  const oldFactorMax = existingMax / baseline;

  const overallFactor = factor / oldFactorMax;
  const newInterpolationArray = [...existingInterpolationArray];
  const hasCustomOffset = constantOffset !== undefined && constantOffset !== null;
  const newLineOffsetArray = paintProp.includes("line")
    ? ["interpolate", ["linear"], ["feature-state", "valueAbs"]]
    : null;

  for (let i = 4; i < newInterpolationArray.length; i += 2) {
    if (typeof newInterpolationArray[i] === "number") {
      newInterpolationArray[i] *= overallFactor;
      if (newLineOffsetArray) {
        const lineOffsetValue = hasCustomOffset
          ? constantOffset
          : -((newInterpolationArray[i] / 2) + MAP_CONSTANTS.defaultOffset);
        newLineOffsetArray.push(newInterpolationArray[i - 1], lineOffsetValue);
      }
    }
  }

  return {
    widthInterpolation: newInterpolationArray,
    lineOffsetInterpolation: newLineOffsetArray
  };
}

/**
 * Safely updates an existing opacity expression by replacing only the default/fallback
 * value with the newOpacity, preserving the rest of the expression.
 *
 * Handles common expression types where the final argument is a default/fallback:
 * - case
 * - match
 * - coalesce
 *
 * For non-expression or unsupported types, returns the numeric newOpacity.
 *
 * @param {any} existingExpr - The current paint property value (could be a number or expression array).
 * @param {number} newOpacity - The new opacity value to apply.
 * @returns {any} - The updated expression/value to set on the layer.
 */
export const updateOpacityExpression = (existingExpr, newOpacity) => {
  if (Array.isArray(existingExpr)) {
    const op = existingExpr[0];
    if (op === "case" || op === "match" || op === "coalesce") {
      const updated = existingExpr.slice(0, existingExpr.length - 1);
      updated.push(newOpacity);
      return updated;
    }
  }
  // Fallback: just set numeric opacity
  return newOpacity;
};


/**
 * Generates a Mapbox GL paint property object based on the provided parameters.
 * This function is designed to create paint properties for various map features such as polygons, lines, circles, and points.
 *
 * @function createPaintProperty
 * @param {Array.<(number|string)>} bins - The different breaks used for the legend
 * @param {string} style - The type of geometries that we want to display on the map. Supported styles include 'polygon-continuous', 'polygon-diverging', 'line-continuous', 'line-diverging', 'circle-continuous', 'circle-diverging', 'point-continuous', and 'point-diverging'.
 * @param {Array.<string>} colours - The array of colours available for the styling. Usually an array of #FFFF
 * @param {float} opacityValue - The current opacity value, between 0 and 1
 * @param {float} widthValue - 
 * @param {Object} layerConfig - Optional layer configuration object that may contain defaultLineOffset
 * @returns The paint property for the given geometries
 */
export function createPaintProperty(bins, style, colours, opacityValue, layerConfig = {}) {
  const shouldFixLineWidth = layerConfig?.shouldFixLineWidth === true;
  if (
    Number.isFinite(layerConfig?.fixedLineWidth) &&
    layerConfig?.shouldFixLineWidth == null
  ) {
    console.warn(
      `[vis-core] fixedLineWidth is set (${layerConfig.fixedLineWidth}) but shouldFixLineWidth is missing. ` +
        `Set shouldFixLineWidth: true.`
    );
  }
  const fixedLineWidth =
    typeof layerConfig?.fixedLineWidth === "number" &&
    Number.isFinite(layerConfig.fixedLineWidth)
      ? layerConfig.fixedLineWidth
      : 3;
  let widthObject = [];
  let colors = [];
  let colorObject = [];
  let functionType = "";
  let width = "";
  const workingBins = style.includes("categorical")
    ? sortCategoricalBins(bins)
    : bins;
  // gets end of current path 
  const path = window.location.pathname;
  
  const lastSegment = path.substring(path.lastIndexOf('/') + 1);
  // gets app name
  const appName = import.meta.env.VITE_APP_NAME;

  // determines whether to use linear or root function for width 
  functionType = chooseLinearOrRootFunction(bins, appName, lastSegment);

  // For continuous styles with only negative values to zero, reverse color mapping
  // so that the most negative (largest magnitude) gets the "hottest" color
  if (style.includes("continuous") && bins.length > 1) {
    const maxBin = Math.max(...bins);
    const minBin = Math.min(...bins);
    
    // Check if we have only negative to zero values (max is 0 or close to 0, min is negative)
    if (maxBin <= 0.001 && minBin < -0.001) {
      colours = [...colours].reverse();
    }
  }

  for (var i = 0; i < workingBins.length; i++) {
    colors.push(workingBins[i]);
    colors.push(colours[i]);
    widthObject.push(workingBins[i]);

    // either linear or root function used for line-width as appropriate 
    width = calculateLineWidth(workingBins, functionType, workingBins[i]);

    widthObject.push(width);
    colorObject.push({ value: workingBins[i], color: colours[i] });
  }

  // line offset expression determined and allocated to line-diverging expression 
  // this ensures line offset is correct if root function used for line-width
  let offsetExpression;
  offsetExpression = determineLineOffsetExpression(bins, widthObject, functionType, layerConfig);

  switch (style) {
    case "polygon-diverging":
    case "polygon-continuous": {
      return {
        "fill-color": [
          "interpolate",
          ["linear"],
          ["feature-state", "value"],
          ...colors,
        ],
        "fill-opacity": [
          "case",
          ["==", ["feature-state", "value"], null],
          0,
          opacityValue ?? 0.65,
        ],
        "fill-outline-color": "rgba(255, 255, 0, 0)",
      };
    }
    case "polygon-categorical":
      // Assuming 'bins' is an array of category values and 'colours' is an array of corresponding colors
      let categoricalColors = [];
      for (let i = 0; i < workingBins.length; i++) {
        categoricalColors.push(workingBins[i]); // Category value
        categoricalColors.push(colours[i]); // Color for the category
      }
      categoricalColors.push(colours[colours.length - 1]); // Default color if no match is found
      return {
        "fill-color": ["match", ["get", "category"], ...categoricalColors],
        "fill-opacity": opacityValue ?? 0.65,
      };
    case "line-continuous":
      return {
        "line-color": [
          "interpolate",
          ["linear"],
          ["feature-state", "value"],
          ...colors,
        ],
        "line-width": shouldFixLineWidth
          ? fixedLineWidth
          : [
              "interpolate",
              ["linear"],
              ["feature-state", "value"],
              ...widthObject,
            ],
        "line-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 1,
        ],
        "line-offset": layerConfig.defaultLineOffset ?? [
          "interpolate",
          ["linear"],
          ["feature-state", "valueAbs"],
          Math.min(...bins), -1,
          Math.max(...bins), -5
        ]
      };
    case "line-diverging":
      return {
        "line-color": [
          "case",
          ["<", ["feature-state", "value"], 0],
          colours[0], // Red for negative values
          [">", ["feature-state", "value"], 0],
          colours[colours.length - 1], // Blue for positive values
          "rgba(0, 0, 0, 1)",
        ],
        "line-width": shouldFixLineWidth
          ? fixedLineWidth
          : [
              "interpolate",
              ["linear"],
              ["feature-state", "valueAbs"],
              ...widthObject,
            ],
        "line-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 1,
        ],
        "line-offset": layerConfig.defaultLineOffset ?? offsetExpression,

      };
    case "line-categorical":
      return {
        "line-color": [
          "match",
          ["feature-state", "value"],
          ...colors,
          "#bdbdbd" // default = grey
        ],
        "line-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 1,
        ],
        "line-width": shouldFixLineWidth ? fixedLineWidth : 3,
        "line-offset": layerConfig.defaultLineOffset !== undefined ? [
          "interpolate",
          ["linear"],
          ["to-number", ["feature-state", "valueAbs"]],
          Math.min(...bins),
          layerConfig.defaultLineOffset,
          Math.max(...bins),
          layerConfig.defaultLineOffset,
        ] : [
          "interpolate",
          ["linear"],
          ["to-number", ["feature-state", "valueAbs"]],
          Math.min(...bins),
          -1,
          Math.max(...bins),
          -5,
        ],
      };
    case "circle-continuous":
    case "circle-diverging": {
      return {
        "circle-color":
          ["interpolate", ["linear"], ["feature-state", "value"], ...colors],
        "circle-stroke-width": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [0, null]]],
          0.0,
          0.5,
        ],
        "circle-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 0.65,
        ],
        "circle-stroke-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 0.2,
        ],
        "circle-radius":
          ["interpolate",
            ["linear"],
            ["to-number", ["feature-state", "valueAbs"]],
            0,
            2, // Line width starts at 1 at the value of 0
            Math.max(...bins),
            25,
          ],
        "circle-stroke-color": "#000000"
      };
    }
    case "circle-categorical": {
      return {
        "circle-color": [
          "match",
          ["feature-state", "value"],
          ...colors,
          "#bdbdbd" // default = grey
        ],
        "circle-stroke-width": 1,
        "circle-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 0.65,
        ],
        "circle-stroke-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 0.2,
        ],
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          0, 2,
          6, 4,
          12, 8
        ],
        "circle-stroke-color": "#000000"
      };
    }
    case "point-continuous":
    case "point-diverging": {
      return {
        "circle-color": [
          "interpolate", ["linear"], ["feature-state", "value"], ...colors
        ],
        "circle-stroke-width": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [0, null]]],
          0.0,
          1,
        ],
        "circle-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 1,
        ],
        "circle-stroke-opacity": [
          "case",
          ["in", ["feature-state", "value"], ["literal", [null]]],
          0,
          opacityValue ?? 0.2,
        ],
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          0, 2,  // Minimum radius at zoom level 0
          12, 4, // Medium radius at zoom level 12
          22, 8 // Maximum radius at zoom level 22
        ],
        "circle-stroke-color": "#666"
      };
    }
    default:
      return {};
  }
}

const chooseLinearOrRootFunction = (bins, appName, lastSegment) => {
  let functionType;

  // Currently on applying root function for noham link diffs
  if (appName === "noham" && lastSegment === "link-result-difference") {
    if (bins.length > 1) {
      const diffs = [];

      // get differences
      for (let i = 1; i < bins.length; i++) {
        diffs.push(Math.abs(bins[i] - bins[i - 1]));
      }

      // calculate standard deviation 
      const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const stdDev = Math.sqrt(
        diffs.reduce((sum, d) => sum + Math.pow(d - avg, 2), 0) / diffs.length
      );

      // compare normalised standard deviation to threshold to determine whether to use linear or root function  
      const threshold = 0.9;
      functionType = stdDev / avg < threshold ? "linear" : "root";
    } else {
      functionType = "";
    }
  } else {
    functionType = "linear";
  }

  return functionType;
};

const calculateLineWidth = (bins, functionType, binValue) => {

  let width;

  if (functionType === "root") {
    // get maximum value and normalise each value  
    const maxAbs = Math.max(...bins.map(b => Math.abs(b)));
    const normalized = Math.abs(binValue) / maxAbs;
    // exponent (higher value deepens curve)
    const exponent = 3;
    const scaled = Math.pow(normalized, 1 / exponent);
    // Ensures width is between 1 and 7.5
    width = 1 + scaled * 7.5;
  } else if (functionType === "linear") {
    // Linear formula - use absolute values for both binValue and max bin
    const maxBinAbs = Math.max(...bins.map(b => Math.abs(b)));
    width = (7.5 / maxBinAbs) * Math.abs(binValue) + 1;
  }
  return width;
};

const determineLineOffsetExpression = (bins, widthObject, functionType, layerConfig = {}) => {

  // Use custom defaultLineOffset if provided, otherwise use default values
  const customLineOffset = layerConfig.defaultLineOffset !== undefined ? layerConfig.defaultLineOffset : null;
  
  // Below either uses root based scaling for offset or linear, depending on width calculation
  // If root function has been used for width, it mirrors this for offset and divides it by 1.3 to avoid the offset being excessive
  // If linear has been used offsets are allocated based off linear scale 
  let offsetExpression;

  if (functionType === "root" && customLineOffset === null) {

    offsetExpression = [
      "/",
      [
        "interpolate",
        ["linear"],
        ["feature-state", "valueAbs"],
        ...widthObject
      ],
      1.3
    ];

  } else if (customLineOffset !== null) {
    
    // If custom line offset is provided, use it regardless of function type
    const minOffset = customLineOffset;
    const maxOffset = customLineOffset;

    offsetExpression = [
      "interpolate",
      ["linear"],
      ["feature-state", "valueAbs"],
      Math.min(...bins), minOffset,
      Math.max(...bins), maxOffset
    ];

  } else {
    
    // Default linear behavior
    const minOffset = -1;
    const maxOffset = -5;

    offsetExpression = [
      "interpolate",
      ["linear"],
      ["feature-state", "valueAbs"],
      Math.min(...bins), minOffset,
      Math.max(...bins), maxOffset
    ];
  }

  return offsetExpression;
}

export const resetPaintProperty = (style) => {
  switch (style) {
    case "polygon-diverging":
    case "polygon-continuous":
    case "polygon-categorical":
      return {
        "fill-color": "rgba(0, 0, 0, 0)",
        "fill-opacity": 0,
        "fill-outline-color": "rgba(0, 0, 0, 0)",
      };
    case "line-continuous":
    case "line-diverging":
    case "line-categorical":
      return {
        "line-color": "rgba(0, 0, 0, 0)",
        "line-width": 0,
        "line-opacity": 0,
        "line-offset": 0,
      };
    case "circle-continuous":
    case "circle-diverging":
    case "circle-categorical":
    case "point-continuous":
    case "point-diverging":
      return {
        "circle-color": "rgb(0, 0, 0)",
        "circle-stroke-width": 0.0,
        "circle-opacity": 0.0,
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          0, 2,  // Minimum radius at zoom level 0
          12, 4, // Medium radius at zoom level 12
          22, 8 // Maximum radius at zoom level 22
        ],
        "circle-stroke-color": "#666"
      };
    default:
      return {};
  }
}

/**
 * Reclassifies data based on the specified style and rounds the values to ensure
 * that successive rounded values are not identical.
 * @function reclassifyData
 * @param {Array.<{id: number, value: string}>} data - The different features that we have.
 * @param {string} style - The type of geometry we have.
 * @param {string} classificationMethod - The method used for data classification.
 * @param {Array} defaultBands - Default bands for classification.
 * @param {Object} currentPage - The current page configuration.
 * @param {Object} queryParams - Query parameters from the visualisation.
 * @param {Object} options - Additional options, e.g., { bandMetricName: 'trse' }
 * @returns {Array.<number>} The different breaks we want for the data we have.
 */
export const reclassifyData = (
  data,
  style,
  classificationMethod,
  defaultBands,
  currentPage,
  queryParams,
  options = {}
) => {
  // Every branch below iterates `data` to derive its breaks. Callers pass the raw
  // visualisation payload, so guard the shape here rather than throwing a bare
  // "data.map is not a function" from deep inside a classification branch.
  if (!Array.isArray(data)) {
    console.warn("reclassifyData received non-array data; returning no bins.", data);
    return [];
  }

  /**
   * Normalises continuous-classification bins so the scale starts at zero.
   * @param {Array<number>} bins - Computed continuous break values.
   * @returns {Array<number>} The normalised bin array.
   */
  const normaliseContinuousBins = (bins) => {
    if (!Array.isArray(bins) || bins.length === 0) {
      return bins;
    }

    if (bins.length === 1) {
      return [0, bins[0]];
    }

    return [0, ...bins.slice(1)];
  };

  /**
   * Helper function to round values and ensure successive values are not identical.
   * It preserves the exact absolute minimum and maximum bounds of the dataset by 
   * skipping rounding for the first and last elements.
   * 
   * @param {Array<number>} values - The array of break values to round.
   * @param {number} sigFigs - The starting number of significant figures.
   * @returns {Array<number>} The array of rounded values with exact min/max bounds.
   */
  const roundValues = (values, sigFigs) => {
    let roundedValues = values.map((value, index) => {
      // Skip rounding for the absolute minimum (first) and maximum (last) bounds
      if (index === 0 || index === values.length - 1) {
        return value;
      }
      return roundToSignificantFigures(value, sigFigs);
    });

    for (let i = 1; i < roundedValues.length; i++) {
      // Only increase sigFigs if the original values are different to prevent 
      // artificially inflating precision for identical break values (e.g., 0.0000000)
      while (values[i] !== values[i - 1] && roundedValues[i] === roundedValues[i - 1] && sigFigs < 10) {
        sigFigs++;
        roundedValues = values.map((value, index) => {
          // Ensure we continue to skip rounding for min/max bounds during recalculation
          if (index === 0 || index === values.length - 1) {
            return value;
          }
          return roundToSignificantFigures(value, sigFigs);
        });
      }
    }
    return roundedValues;
  };

  function replaceZeroValues(num) {
    return num === 0 ? 0.01 : num;
  }

  function replaceZeroPointValues(num) {
    return num === 0.01 ? 0 : num;
  }

  if (style.includes("continuous")) {
    let values = data.map((value) => value.value);

    //* NB BELOW COMMENTED OUT AS YIELDS BUGGY/SEEMING BROKEN RESULTS.
    // // If equidistant is selected but explicit bands were provided (e.g. from BandEditor reset),
    // // prefer the provided bands so the band count matches the editor.
    // if (
    //   classificationMethod === "e" &&
    //   options.customBands &&
    //   Array.isArray(options.customBands) &&
    //   options.customBands.length > 0
    // ) {
    //   return normaliseContinuousBins(options.customBands);
    // }

    if (classificationMethod === "c") {
      // Use custom bands if provided
      if (options.customBands && Array.isArray(options.customBands) && options.customBands.length > 0) {
        // TODO decide whether to reinstate normalisation here -- what if user wants a non-zero floor?
        return options.customBands;
        // return normaliseContinuousBins(options.customBands);
      }
      // Fallback to default method if no custom bands
      classificationMethod = "d";
    }
    if (classificationMethod === "d") {
      // Use getMetricDefinition to get the appropriate metric definition
      const metric = getMetricDefinition(defaultBands, currentPage, queryParams, options);
      if (metric?.values?.length) {
        // Return explicit band values as-is; the user configured these intentionally
        // (e.g. values: [5, 20, 40, 60, 80]) and normalising to 0 would discard that.
        return metric.values;
      }
      // Fallback to page-level defaultClassification if specified, otherwise quantile.
      // A display-mode entry that only defines difference bands lands here for continuous
      // layers, and is classified from the data rather than left unbanded.
      classificationMethod = options.defaultClassification ?? "q";
    }
    if (classificationMethod === "l") {
      values = values.map(replaceZeroValues);
    }

    let unroundedBins;

    // Apply the appropriate classification method
    switch (classificationMethod) {
      case "j": // Jenks Natural Breaks
        unroundedBins = jenksBreaks(values, 8);
        break;
      
      case "s": // Standard Deviation
        unroundedBins = standardDeviationBreaks(values, 7);
        break;
      
      case "h": // Head/Tail Breaks
        unroundedBins = headTailBreaks(values);
        break;
      
      case "q": // Quantile
      case "l": // Logarithmic
      case "k": // K-means
      default:
        // Use chroma for these methods
        unroundedBins = [...new Set(chroma.limits(values, classificationMethod, 8))];
        break;
    }

    let roundedBins = [...new Set(roundValues(unroundedBins, 2))];
    if (classificationMethod === "l") {
      roundedBins = roundedBins.map(replaceZeroPointValues);
    }
    return normaliseContinuousBins(roundedBins);
  } else if (style.includes("categorical")) {
    let values = [...new Set(data.map((value) => value.value))];
    return values;
  } else if (style.includes("diverging")) {
    let absValues = data.map((value) => Math.abs(value.value));

    //* NB BELOW COMMENTED OUT AS YIELDS BUGGY/SEEMING BROKEN RESULTS.
    // // If equidistant is selected but explicit bands were provided (e.g. from BandEditor reset),
    // // prefer the provided bands so the band count matches the editor.
    // if (
    //   classificationMethod === "e" &&
    //   options.customBands &&
    //   Array.isArray(options.customBands) &&
    //   options.customBands.length > 0
    // ) {
    //   return options.customBands;
    // }

    if (classificationMethod === "c") {
      // Use custom bands if provided
      if (options.customBands && Array.isArray(options.customBands) && options.customBands.length > 0) {
        return options.customBands;
      }
      // Fallback to default method if no custom bands
      classificationMethod = "d";
    }
    if (classificationMethod === "d") {
      // Use getMetricDefinition to get the appropriate metric definition
      const metric = getMetricDefinition(defaultBands, currentPage, queryParams, options);
      if (metric?.differenceValues?.length) {
        return !style.includes("line")
          ? metric.differenceValues
          : metric.differenceValues.slice(metric.differenceValues.length / 2);
      }
      // Fallback to page-level defaultClassification if specified, otherwise quantile.
      // A display-mode entry with no difference bands is classified from the data rather
      // than banded against the wrong units.
      classificationMethod = options.defaultClassification ?? "q";
    }
    if (classificationMethod === "l") {
      absValues = absValues.map(replaceZeroValues);
    }

    let unroundedBins;

    // Apply the appropriate classification method
    switch (classificationMethod) {
      case "j": // Jenks Natural Breaks
        unroundedBins = jenksBreaks(absValues, 4);
        break;
      
      case "s": // Standard Deviation
        unroundedBins = standardDeviationBreaks(absValues, 6);
        break;
      
      case "h": // Head/Tail Breaks
        unroundedBins = headTailBreaks(absValues);
        // Limit to 3 classes for diverging
        unroundedBins = unroundedBins.slice(0, Math.min(6, unroundedBins.length));
        break;
      
      case "q": // Quantile
      case "l": // Logarithmic
      case "k": // K-means
      default:
        unroundedBins = [...new Set(chroma.limits(absValues, classificationMethod, 4))];
        break;
    }

    let roundedBins = unroundedBins.map((ele) => Math.round(ele * 100) / 100);
    if (classificationMethod === "l") {
      roundedBins = roundedBins.map(replaceZeroPointValues);
    }
    roundedBins = roundedBins.filter((value) => value !== 0);
    roundedBins = [...new Set(roundedBins)]; 
    roundedBins = roundedBins.slice(-4);  
    if (style.includes("line")) return [0, ...roundedBins];
    const negativeBins = roundedBins.slice().reverse().map((val) => -val);
    return [...negativeBins, 0, ...roundedBins];
  } else {
    console.log("Style not recognized");
    return [];
  }
};

/**
 * Reclassifies GeoJSON data based on the provided style.
 * This function categorizes GeoJSON data into different groups or classes depending on the style specified.
 *
 * @function reclassifyGeoJSONData
 * @param {Array.<{id: number, value: string}>} data - The differents feature that we have 
 * @param {string} style - The type of geometry we have
 * @returns The differents breaks we want for the data we have
 */
export const reclassifyGeoJSONData = (data, style) => {
  if (style.includes("continuous")) {
    console.log("Continuous classification not implemented for GeoJSON data");
    return;
  } else if (style.includes("categorical")) {
    let categories = new Set();
    data.features.forEach((feature) => {
      if (feature.properties.hasOwnProperty("category")) {
        categories.add(feature.properties.category);
      }
    });
    console.log("Unique categories identified for categorical data");
    return Array.from(categories);
  } else {
    console.log("Style not recognized");
    return [];
  }
};

/**
   * Generates the style configuration for a regular layer based on the geometry
   * type of the layer.
   *
   * @property {string} geometryType - The type of geometry for the layer. Possible values are "polygon", "line", or "point".
   * @returns {Object} The style configuration object for the layer.
   */
export const getLayerStyle = (geometryType) => {
  switch (geometryType) {
    case "polygon":
      return {
        id: "",
        type: "fill",
        source: "",
        paint: {
          "fill-color": "rgba(255, 255, 0, 0)",
          "fill-outline-color": "rgba(195, 195, 195, 1)",
          "fill-opacity": 0
        },
      };
    case "line":
      return {
        id: "",
        type: "line",
        source: "",
        paint: {
          "line-color": "black",
          "line-opacity": 0.8,
        },
      };
    case "point":
      return {
        id: "",
        type: "circle",
        source: "",
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            0, 2,
            12, 8,
            22, 15
          ],
          "circle-color": "#1E90FF",
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 2,
          "circle-opacity": 0.85
        },
      };

    case "symbol":
      return {
        id: "",
        type: "symbol",
        source: "",
        layout: {
          "icon-image": ["get", "icon_name"],
          "icon-size": 1,
          "icon-allow-overlap": true,
          "icon-ignore-placement": true
        },
        paint: {
          "icon-opacity": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            0,
            1
          ]
        }
      }
    default:
      return {};
  }
};

/**
 * Generates the style configuration for a hover layer based on the geometry
 * type of the layer.
 * @component
 * @property {string} geometryType - The type of geometry for the hover layer. Possible values are "polygon", "line", or "point".
 * @returns {Object} The style configuration object for the hover layer.
 */
export const getHoverLayerStyle = (geometryType, layerConfig = {}) => {
  const specs = getHoverLayerSpecs(geometryType, { basePaint: layerConfig?.customPaint });
  const core = specs[specs.length - 1];
  return core ? { id: "", ...core.layer } : {};
};

/**
 * Generates the style configuration for a selected layer based on the layer
 * type (e.g., "fill", "line", "circle", "symbol", "polygon", or "point"). 
 * For polygon layers ("fill" type), this function will always return an outline style.
 * @component
 * @property {string} layerType - The type of layer. Possible values are "fill", "line", "circle", "symbol", "polygon", "point", etc.
 * @returns {Object} The style configuration object for the selected layer.
 */
export const getSelectedLayerStyle = (layerType) => {
  const geometryType = { fill: "polygon", circle: "point" }[layerType] ?? layerType;
  const specs = getHoverLayerSpecs(geometryType, { hoverable: false });
  const core = specs[specs.length - 1];
  if (!core) {
    console.warn(`Unhandled layer type: ${layerType}`);
    return {};
  }
  return { id: "", ...core.layer };
};

/**
 * Retrieves the source layer of a specified layer from a map.
 *
 * @param {Object} map - The map object from which to retrieve the layer.
 * @param {string} layerId - The ID of the layer to retrieve the source layer from.
 * @returns {string|null} The source layer of the specified layer, or null if the layer does not exist.
 */
export const getSourceLayer = (map, layerId) => {
  const layer = map.getLayer(layerId);
  return layer ? layer['sourceLayer'] : null;
};

/**
 * Safely retrieves the value from a feature's state.
 * @param {Object} feature - The map feature
 * @returns {*} The feature state value, or undefined if not available
 */
export const getFeatureStateValue = (feature) => {
  return feature?.state?.value;
};

/**
 * Returns true if the layer exists on the map and is not hidden via
 * `layout.visibility: "none"`.
 *
 * `map.getLayer()` alone is not enough to decide whether a layer can be
 * interacted with, as it still returns layers that the user has switched off.
 * `queryRenderedFeatures` can also still return the layer's features until the
 * next frame after it is hidden.
 *
 * @param {Object} map - The MapLibre map instance.
 * @param {string} layerId - The layer ID to check.
 * @returns {boolean} True if the layer exists and is visible.
 */
export const isLayerVisibleOnMap = (map, layerId) => {
  if (!map?.getLayer(layerId)) return false;
  return map.getLayoutProperty?.(layerId, "visibility") !== "none";
};

/**
 * Returns true if a layer currently draws features that have no data at zero
 * opacity, which makes those features invisible.
 *
 * This reads the live paint value instead of relying on the layer's config, so
 * it stays correct for layers that draw no-data features visibly, such as
 * "polygon-categorical" styles, non-stylable layers and custom app paint.
 *
 * @param {Object} map - The MapLibre map instance.
 * @param {string} layerId - The layer ID to check.
 * @param {Object} [layerConfig] - The layer's page configuration.
 * @returns {boolean} True if no-data features on this layer are invisible.
 */
export const isNoDataHiddenByPaint = (map, layerId, layerConfig) => {
  const layerType = map?.getLayer(layerId)?.type;
  if (!["fill", "line", "circle"].includes(layerType)) return false;

  const opacity = map.getPaintProperty?.(layerId, getOpacityProperty(layerType));
  if (opacity === 0) return Boolean(layerConfig?.isStylable);
  if (!Array.isArray(opacity) || opacity[0] !== "case" || opacity[2] !== 0) return false;

  const condition = JSON.stringify(opacity[1]);
  return condition.includes('["feature-state","value"]') && condition.includes("null");
};

// Layers the user has set to 0 with the opacity slider, per map. This can't be read from
// the paint value alone, because some layers are invisible by design so that they can be
// hovered and clicked, and those must keep working.
const layersZeroedBySlider = new WeakMap();

/**
 * Records a new opacity slider value for a layer on a map.
 *
 * @param {Object} map - The MapLibre map instance.
 * @param {string} layerId - The ID of the layer the slider controls.
 * @param {number} opacity - The new slider value.
 */
export const recordSliderOpacity = (map, layerId, opacity) => {
  if (opacity !== 0) {
    layersZeroedBySlider.get(map)?.delete(layerId);
    return;
  }
  if (!layersZeroedBySlider.has(map)) layersZeroedBySlider.set(map, new Set());
  layersZeroedBySlider.get(map).add(layerId);
};

/**
 * Returns true if the user has set a layer to 0 with the opacity slider, which makes
 * the whole layer invisible. Also checks the live opacity, so an out-of-date record
 * can't block hover on a layer that is being drawn.
 *
 * @param {Object} map - The MapLibre map instance.
 * @param {string} layerId - The layer ID to check. For a spider layer, pass its base layer.
 * @returns {boolean} True if the slider has made this layer invisible.
 */
export const isLayerZeroedBySlider = (map, layerId) => {
  if (!layersZeroedBySlider.get(map)?.has(layerId)) return false;

  const layerType = map.getLayer(layerId)?.type;
  if (!layerType) return false;

  // The slider only changes the last value of an opacity expression
  const opacity = map.getPaintProperty(layerId, getOpacityProperty(layerType));
  return (Array.isArray(opacity) ? opacity[opacity.length - 1] : opacity) === 0;
};

/**
 * Decides whether a feature under the cursor should get hover effects and a
 * tooltip. Features with data are always hoverable. For a feature with no data:
 * 1. `shouldHaveHoverOnlyOnData: true` on the layer excludes it.
 * 2. Otherwise an explicit `hoverNulls` on the layer decides.
 * 3. Otherwise it is excluded only if the layer draws it invisibly.
 *
 * @param {Object} map - The MapLibre map instance.
 * @param {Object} feature - The feature returned by `queryRenderedFeatures`.
 * @param {Object} [layerConfig] - The page configuration of the feature's layer.
 * @returns {boolean} True if the feature should respond to hover.
 */
export const isFeatureHoverable = (map, feature, layerConfig) => {
  const value = getFeatureStateValue(feature);
  if (value !== null && value !== undefined) return true;
  if (layerConfig?.shouldHaveHoverOnlyOnData) return false;
  if (typeof layerConfig?.hoverNulls === "boolean") return layerConfig.hoverNulls;
  return !isNoDataHiddenByPaint(map, feature.layer.id, layerConfig);
};

/**
 * Returns true if a MapLibre layer belongs to the application (i.e. not part
 * of the basemap style).
 *
 * Uses the set of source IDs that were present in the map style at the point
 * it first loaded — before any application sources were registered — to
 * distinguish basemap layers from application layers.  This is more robust
 * than comparing against a hard-coded source name such as "default".
 *
 * @param {Object} layer          - A MapLibre layer object from `getStyle().layers`.
 * @param {Set<string>} baseSourceIds - Set of source IDs belonging to the basemap.
 * @returns {boolean}
 */
export const isApplicationLayer = (layer, baseSourceIds) => {
  if (!layer || !layer.source) return false;
  if (layer.source === "default") return false;
  if (!baseSourceIds || baseSourceIds.size === 0) return true;
  return !baseSourceIds.has(layer.source);
};

/**
 * Validates that a point object has valid numeric x and y coordinates.
 * @param {Object} point - The point object to validate
 * @returns {boolean} - Whether the point has valid coordinates
 */
export const isValidPoint = (point) => {
  return (
    point != null &&
    typeof point.x === 'number' &&
    typeof point.y === 'number' &&
    !Number.isNaN(point.x) &&
    !Number.isNaN(point.y)
  );
};

/**
 * Recursively checks if a paint expression contains null values in positions
 * where numbers are expected.
 * 
 * @param {*} value - The value to check
 * @returns {boolean} - Whether the value is valid
 */
export const isValidPaintExpression = (value) => {
  // null and undefined are invalid
  if (value === null || value === undefined) {
    return false;
  }
  
  // NaN is invalid
  if (typeof value === 'number' && Number.isNaN(value)) {
    return false;
  }
  
  // For arrays (expressions), check each element
  if (Array.isArray(value)) {
    // Empty arrays are technically valid
    if (value.length === 0) {
      return true;
    }
    
    // Check for null in numeric positions of common expressions
    const expressionType = value[0];
    
    // For interpolate expressions, check that numeric stops don't have null values
    if (expressionType === 'interpolate' || expressionType === 'interpolate-hcl' || expressionType === 'interpolate-lab') {
      // Format: ['interpolate', interpolation, input, stop1, output1, stop2, output2, ...]
      // Check stops (indices 3, 5, 7, ...) and outputs (indices 4, 6, 8, ...)
      for (let i = 3; i < value.length; i++) {
        const item = value[i];
        // Stop values (odd indices after position 2) must be numbers
        if ((i - 3) % 2 === 0 && (item === null || item === undefined)) {
          console.warn(`Invalid null stop value in interpolate expression at index ${i}`);
          return false;
        }
        // Output values should not be null for numeric outputs
        if ((i - 3) % 2 === 1 && item === null) {
          console.warn(`Invalid null output value in interpolate expression at index ${i}`);
          return false;
        }
      }
    }
    
    // For step expressions
    if (expressionType === 'step') {
      // Format: ['step', input, defaultOutput, stop1, output1, stop2, output2, ...]
      for (let i = 2; i < value.length; i++) {
        if (value[i] === null || value[i] === undefined) {
          console.warn(`Invalid null value in step expression at index ${i}`);
          return false;
        }
      }
    }
    
    // For case expressions, check that outputs are not null
    if (expressionType === 'case') {
      // Format: ['case', condition1, output1, condition2, output2, ..., fallback]
      // Outputs are at indices 2, 4, 6, ... and fallback is the last element
      for (let i = 2; i < value.length; i += 2) {
        if (value[i] === null) {
          console.warn(`Invalid null output in case expression at index ${i}`);
          return false;
        }
      }
      // Check fallback (last element)
      if (value[value.length - 1] === null) {
        console.warn('Invalid null fallback in case expression');
        return false;
      }
    }
    
    // For match expressions
    if (expressionType === 'match') {
      // Format: ['match', input, label1, output1, label2, output2, ..., fallback]
      // Fallback is the last element
      if (value[value.length - 1] === null) {
        console.warn('Invalid null fallback in match expression');
        return false;
      }
    }
    
    // For coalesce, all values except the last can potentially be null (that's the point)
    // but the last one (fallback) should not be null
    if (expressionType === 'coalesce') {
      if (value[value.length - 1] === null) {
        console.warn('Invalid null fallback in coalesce expression');
        return false;
      }
    }
  }
  
  return true;
};

/**
 * Checks if a paint property value is valid for Maplibre GL JS.
 * Values must not be null, undefined, or NaN.
 * 
 * @param {*} value - The value to validate
 * @returns {boolean} - Whether the value is valid
 */
export const isValidPaintValue = (value) => {
  if (value === null || value === undefined) {
    return false;
  }
  
  // Check for NaN (only applies to numbers)
  if (typeof value === 'number' && Number.isNaN(value)) {
    return false;
  }
  
  // For arrays (expressions), do deeper validation
  if (Array.isArray(value)) {
    return isValidPaintExpression(value);
  }
  
  return true;
};

/**
 * Applies paint properties to a map layer.
 * Skips null, undefined, or invalid values to prevent Maplibre errors.
 * 
 * @param {object} map - The Maplibre GL JS map instance
 * @param {string} layerName - The layer name to apply properties to
 * @param {object} paintProperty - Object of paint property key-value pairs
 */
export const applyPaintProperties = (map, layerName, paintProperty) => {
  if (!paintProperty || typeof paintProperty !== 'object') {
    return;
  }

  Object.entries(paintProperty).forEach(([key, value]) => {
    // Skip invalid values
    if (!isValidPaintValue(value)) {
      console.warn(
        `Skipping paint property "${key}" on layer "${layerName}": invalid value`,
        value
      );
      return;
    }

    try {
      map.setPaintProperty(layerName, key, value);
    } catch (error) {
      console.error(
        `Failed to set paint property "${key}" on "${layerName}":`,
        error,
        'Value was:',
        value
      );
    }
  });
};

/**
  * Checks whether all the features in a GeoJSON feature collection have non-null geometries.
  *
  * @param {Object} featureCollection - The GeoJSON feature collection to check.
  * @returns {boolean} True if all features have non-null geometries; otherwise, false.
  */
export function checkGeometryNotNull(featureCollection) {
  // Check if the feature collection is provided
  if (
    !featureCollection ||
    !featureCollection.features ||
    featureCollection.features.length === 0
  ) {
    return false; // Return false if the feature collection is empty or undefined
  }

  // Iterate through each feature in the feature collection
  for (let feature of featureCollection.features) {
    // Check if the geometry property exists and is not null
    if (!feature.geometry || feature.geometry === null) {
      return false; // Return false if geometry is null for any feature
    }
  }

  return true; // Return true if geometry is not null for all features
}

/**
 * Checks if any feature in the feature collection has a non-null geometry using Array.some().
 *
 * @param {Object} featureCollection - A GeoJSON FeatureCollection object.
 * @returns {boolean} - Returns true if at least one geometry is not null, otherwise false.
 */
export function hasAnyGeometryNotNull(featureCollection) {
  // Validate that the feature collection and its features array exist and are not empty
  if (
    !featureCollection ||
    !Array.isArray(featureCollection.features) ||
    featureCollection.features.length === 0
  ) {
    return false; // No features to check
  }

  // Use the 'some' method to check for at least one non-null geometry
  return featureCollection.features.some(feature => !!feature.geometry);
}

/**
 * Returns the provided bufferSize if set; otherwise 7 for 'line' geometry, else 0.
 * @param {string} geometryType - Layer geometry type (e.g., 'line', 'point', 'polygon').
 * @param {*} bufferSize - Existing buffer size; used if not null/undefined.
 * @returns {*} Resolved buffer size.
 */
export function getDefaultLayerBufferSize(geometryType, bufferSize) {
  const BUFFER_FLOOR = 3; // Minimum buffer size in pixels
  const defaultBuffer = geometryType === 'line' ? 10 : 0;
  const resolvedBuffer = bufferSize != null ? bufferSize : defaultBuffer;
  // Apply floor to ensure minimum buffer size
  return Math.max(BUFFER_FLOOR, resolvedBuffer);
}
