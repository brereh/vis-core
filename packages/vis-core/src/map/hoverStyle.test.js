import chroma from "chroma-js";
import {
  HOVER_COLOURS,
  SELECTED_COLOURS,
  addHoverLayers,
  applyHoverTheme,
  buildHoverGeometryPaint,
  getHoverLayerSpecs,
  highlightColour,
  offsetNumericExpression,
  removeHoverLayers,
  syncHoverLayers,
} from "./hoverStyle";
import { getHoverLayerStyle, getSelectedLayerStyle } from "../utils/map";

const IS_SELECTED = ["boolean", ["feature-state", "selected"], false];
const IS_HOVERED = ["boolean", ["feature-state", "hover"], false];
const WHEN_ACTIVE = ["case", ["any", IS_SELECTED, IS_HOVERED], 1, 0];
const WHEN_SELECTED = ["case", IS_SELECTED, 1, 0];

/** A minimal stand-in for a MapLibre map that stores layers and their paint. */
const createMap = (layers = {}) => {
  const store = { ...layers };
  return {
    store,
    getLayer: jest.fn((id) => store[id]),
    addLayer: jest.fn((layer) => {
      store[layer.id] = layer;
    }),
    removeLayer: jest.fn((id) => {
      delete store[id];
    }),
    getPaintProperty: jest.fn((id, prop) => store[id]?.paint?.[prop]),
    setPaintProperty: jest.fn((id, prop, value) => {
      store[id].paint = { ...store[id].paint, [prop]: value };
    }),
  };
};

describe("hover colours", () => {
  it.each(["light", "dark"])("pairs two strongly contrasting tones on the %s theme", (theme) => {
    const { core, halo } = HOVER_COLOURS[theme];
    expect(chroma.contrast(core, halo)).toBeGreaterThanOrEqual(7);
  });

  it("puts the tone that contrasts with the base map on the outside", () => {
    expect(chroma(HOVER_COLOURS.light.core).luminance()).toBeLessThan(0.1);
    expect(chroma(HOVER_COLOURS.dark.core).luminance()).toBeGreaterThan(0.9);
  });

  it("does not reuse the red that marks a selected feature", () => {
    ["light", "dark"].forEach((theme) => {
      const selectedColour = SELECTED_COLOURS[theme].core;
      expect(chroma.deltaE(HOVER_COLOURS[theme].core, selectedColour)).toBeGreaterThan(25);
    });
  });
});

describe("selection highlight", () => {
  it.each(["light", "dark"])("pairs the selection red with a contrasting halo on the %s theme", (theme) => {
    const { core, halo } = SELECTED_COLOURS[theme];
    expect(chroma.contrast(core, halo)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["polygon", "line", "point"])("shares one pair of layers with hover for a %s", (type) => {
    // One pair, not one per highlight: each layer is drawn over every feature, so it costs frames.
    expect(getHoverLayerSpecs(type).map((spec) => spec.suffix)).toEqual(["-hover-halo", "-hover"]);
  });

  it("colours a band red when its feature is selected and navy when only hovered", () => {
    ["light", "dark"].forEach((theme) => {
      ["halo", "core"].forEach((band) => {
        expect(highlightColour(band, theme)).toEqual([
          "case", IS_SELECTED, SELECTED_COLOURS[theme][band], HOVER_COLOURS[theme][band],
        ]);
      });
    });
  });

  it("is what getSelectedLayerStyle returns, showing on selection only", () => {
    expect(getSelectedLayerStyle("fill").paint["line-color"]).toEqual(highlightColour("core"));
    expect(getSelectedLayerStyle("fill").paint["line-opacity"]).toEqual(WHEN_SELECTED);
    expect(getSelectedLayerStyle("polygon").paint["line-color"]).toEqual(highlightColour("core"));
    expect(getSelectedLayerStyle("circle").paint["circle-stroke-opacity"]).toEqual(WHEN_SELECTED);
  });

  it("keeps the shared pair sized and themed", () => {
    const map = createMap({
      stations: { type: "circle", paint: { "circle-radius": 6, "circle-stroke-width": 2 } },
      "stations-hover-halo": { type: "circle", paint: {} },
      "stations-hover": { type: "circle", paint: {} },
    });

    syncHoverLayers(map, "stations");
    applyHoverTheme(map, "stations", "dark");

    expect(map.store["stations-hover-halo"].paint).toEqual({
      "circle-radius": 8,
      "circle-stroke-color": highlightColour("halo", "dark"),
    });
    expect(map.store["stations-hover"].paint).toEqual({
      "circle-radius": 9.5,
      "circle-stroke-color": highlightColour("core", "dark"),
    });
  });
});

describe("offsetNumericExpression", () => {
  it("adds to a constant", () => {
    expect(offsetNumericExpression(3, 2)).toBe(5);
  });

  it("adds to each output of a zoom interpolation, which cannot be nested", () => {
    expect(
      offsetNumericExpression(["interpolate", ["linear"], ["zoom"], 0, 2, 12, 8], 1.5)
    ).toEqual(["interpolate", ["linear"], ["zoom"], 0, 3.5, 12, 9.5]);
  });

  it("adds to each output of a zoom step", () => {
    expect(offsetNumericExpression(["step", ["zoom"], 1, 10, 4], 2)).toEqual([
      "step",
      ["zoom"],
      3,
      10,
      6,
    ]);
  });

  it("wraps a data-driven expression", () => {
    const width = ["interpolate", ["linear"], ["feature-state", "value"], 0, 1, 100, 8];
    expect(offsetNumericExpression(width, 3)).toEqual(["+", width, 3]);
  });

  it("returns null for values it cannot offset", () => {
    expect(offsetNumericExpression(undefined, 1)).toBeNull();
    expect(offsetNumericExpression({ stops: [[0, 1]] }, 1)).toBeNull();
    expect(offsetNumericExpression(NaN, 1)).toBeNull();
  });
});

describe("getHoverLayerSpecs", () => {
  it.each(["polygon", "line", "point"])("draws %s highlights as a halo under a core", (type) => {
    const specs = getHoverLayerSpecs(type);
    expect(specs.map((spec) => spec.suffix)).toEqual(["-hover-halo", "-hover"]);
  });

  it.each([
    ["polygon", "line-opacity"],
    ["line", "line-opacity"],
    ["point", "circle-stroke-opacity"],
  ])("only shows the %s highlight on a hovered or selected feature", (type, opacityProp) => {
    getHoverLayerSpecs(type).forEach(({ layer }) => {
      expect(layer.paint[opacityProp]).toEqual(WHEN_ACTIVE);
    });
  });

  it.each([
    ["polygon", "line-opacity"],
    ["line", "line-opacity"],
    ["point", "circle-stroke-opacity"],
  ])("only shows the %s highlight on selection for a layer without hover", (type, opacityProp) => {
    getHoverLayerSpecs(type, { hoverable: false }).forEach(({ layer }) => {
      expect(layer.paint[opacityProp]).toEqual(WHEN_SELECTED);
    });
  });

  it("uses the theme's colours", () => {
    const [halo, core] = getHoverLayerSpecs("polygon", { theme: "dark" });
    expect(halo.layer.paint["line-color"]).toEqual(highlightColour("halo", "dark"));
    expect(core.layer.paint["line-color"]).toEqual(highlightColour("core", "dark"));
  });

  it("keeps the polygon halo within 4px, wider than the core", () => {
    const [halo, core] = getHoverLayerSpecs("polygon");
    const outputs = (expr) => expr.slice(3).filter((_, i) => i % 2 === 1);
    expect(Math.max(...outputs(halo.layer.paint["line-width"]))).toBeLessThanOrEqual(4);
    outputs(halo.layer.paint["line-width"]).forEach((width, i) => {
      expect(width).toBeGreaterThan(outputs(core.layer.paint["line-width"])[i]);
    });
  });

  it("leaves the inside of a point visible", () => {
    getHoverLayerSpecs("point").forEach(({ layer }) => {
      expect(layer.paint["circle-opacity"]).toBe(0);
    });
  });

  it("lights up a centred line itself, with an edge either side", () => {
    const [halo, core] = getHoverLayerSpecs("line", { basePaint: { "line-width": 4 } });
    expect(halo.layer.paint).toMatchObject({ "line-gap-width": 4, "line-width": 1.5, "line-offset": 0 });
    expect(core.layer.paint).toMatchObject({ "line-gap-width": 0, "line-width": 4, "line-offset": 0 });
  });

  it.each([-3, 3])("draws nothing beside a line offset by %d but a hairline edge", (offset) => {
    const [halo, core] = getHoverLayerSpecs("line", {
      basePaint: { "line-width": 4, "line-offset": offset },
    });
    expect(halo.layer.paint).toMatchObject({
      "line-gap-width": 4,
      "line-width": 1,
      "line-offset": offset,
    });
    expect(core.layer.paint).toMatchObject({
      "line-gap-width": 0,
      "line-width": 4,
      "line-offset": offset,
    });
  });

  it("follows zoom-driven widths and offsets as they are", () => {
    const width = ["interpolate", ["linear"], ["zoom"], 5, 1, 15, 6];
    const offset = ["interpolate", ["linear"], ["zoom"], 5, -2, 15, -8];
    const [halo, core] = getHoverLayerSpecs("line", {
      basePaint: { "line-width": width, "line-offset": offset },
    });
    expect(halo.layer.paint).toMatchObject({ "line-gap-width": width, "line-offset": offset });
    expect(core.layer.paint).toMatchObject({ "line-width": width, "line-offset": offset });
  });

  it("swaps image markers to their selected image, otherwise their hover image", () => {
    const [symbol] = getHoverLayerSpecs("symbol");
    expect(symbol.suffix).toBe("-hover");
    expect(symbol.layer.layout["icon-image"]).toEqual([
      "case",
      IS_SELECTED,
      ["concat", ["get", "icon_name"], "-select"],
      ["concat", ["get", "icon_name"], "-hover"],
    ]);
    expect(symbol.layer.paint["icon-opacity"]).toEqual(WHEN_ACTIVE);
  });

  it("returns nothing for an unknown geometry type", () => {
    expect(getHoverLayerSpecs("raster")).toEqual([]);
  });
});

describe("buildHoverGeometryPaint", () => {
  it("rings a point outside its own radius and stroke", () => {
    const { halo, core } = buildHoverGeometryPaint("point", {
      "circle-radius": 6,
      "circle-stroke-width": 2,
    });
    expect(halo["circle-radius"]).toBe(8);
    expect(core["circle-radius"]).toBe(9.5);
  });

  it("falls back to MapLibre's defaults when the base layer sets nothing", () => {
    expect(buildHoverGeometryPaint("line").halo).toEqual({
      "line-gap-width": 1,
      "line-width": 1.5,
      "line-offset": 0,
    });
    expect(buildHoverGeometryPaint("point").halo).toEqual({ "circle-radius": 6 });
  });
});

describe("getHoverLayerStyle (legacy single-layer accessor)", () => {
  it("returns the core hover layer", () => {
    const style = getHoverLayerStyle("polygon");
    expect(style.type).toBe("line");
    expect(style.paint["line-color"]).toEqual(highlightColour("core"));
  });

  it("returns an empty object for an unknown geometry type", () => {
    expect(getHoverLayerStyle("raster")).toEqual({});
  });
});

describe("addHoverLayers / removeHoverLayers", () => {
  it("adds both layers on the base layer's source", () => {
    const map = createMap();
    addHoverLayers(map, {
      baseLayerId: "links",
      geometryType: "line",
      source: "links",
      sourceLayer: "geometry",
      theme: "dark",
    });

    expect(map.addLayer.mock.calls.map(([layer]) => layer.id)).toEqual([
      "links-hover-halo",
      "links-hover",
    ]);
    map.addLayer.mock.calls.forEach(([layer]) => {
      expect(layer).toMatchObject({
        source: "links",
        "source-layer": "geometry",
        metadata: { isStylable: false },
      });
    });
  });

  it("omits source-layer for GeoJSON sources", () => {
    const map = createMap();
    addHoverLayers(map, { baseLayerId: "zones", geometryType: "polygon", source: "zones" });
    map.addLayer.mock.calls.forEach(([layer]) => {
      expect(layer).not.toHaveProperty("source-layer");
    });
  });

  it("does not add a layer twice", () => {
    const map = createMap({ "zones-hover-halo": {}, "zones-hover": {} });
    addHoverLayers(map, { baseLayerId: "zones", geometryType: "polygon", source: "zones" });
    expect(map.addLayer).not.toHaveBeenCalled();
  });

  it("removes whichever highlight layers exist", () => {
    const map = createMap({ "zones-hover": {} });
    removeHoverLayers(map, "zones");
    expect(map.removeLayer).toHaveBeenCalledTimes(1);
    expect(map.removeLayer).toHaveBeenCalledWith("zones-hover");
  });
});

describe("syncHoverLayers", () => {
  it("follows a line's live, data-driven width and offset", () => {
    const width = ["interpolate", ["linear"], ["feature-state", "value"], 0, 1, 100, 17];
    const offset = ["interpolate", ["linear"], ["feature-state", "valueAbs"], 0, -1.25, 100, -9.25];
    const map = createMap({
      links: { type: "line", paint: { "line-width": width, "line-offset": offset } },
      "links-hover-halo": { type: "line", paint: {} },
      "links-hover": { type: "line", paint: {} },
    });

    syncHoverLayers(map, "links");

    expect(map.store["links-hover-halo"].paint).toEqual({
      "line-gap-width": width,
      "line-width": 1,
      "line-offset": offset,
    });
    expect(map.store["links-hover"].paint).toEqual({
      "line-gap-width": 0,
      "line-width": width,
      "line-offset": offset,
    });
  });

  it("follows a point's live radius, including spider overlays", () => {
    const radius = ["interpolate", ["linear"], ["zoom"], 0, 2, 12, 8];
    const map = createMap({
      "stations-spider": {
        type: "circle",
        paint: { "circle-radius": radius, "circle-stroke-width": 1 },
      },
      "stations-spider-hover-halo": { type: "circle", paint: {} },
      "stations-spider-hover": { type: "circle", paint: {} },
    });

    syncHoverLayers(map, "stations-spider");

    expect(map.store["stations-spider-hover-halo"].paint["circle-radius"]).toEqual([
      "interpolate", ["linear"], ["zoom"], 0, 3, 12, 9,
    ]);
    expect(map.store["stations-spider-hover"].paint["circle-radius"]).toEqual([
      "interpolate", ["linear"], ["zoom"], 0, 4.5, 12, 10.5,
    ]);
  });

  it("leaves polygon outlines alone", () => {
    const map = createMap({
      zones: { type: "fill", paint: {} },
      "zones-hover-halo": { type: "line", paint: {} },
      "zones-hover": { type: "line", paint: {} },
    });
    syncHoverLayers(map, "zones");
    expect(map.setPaintProperty).not.toHaveBeenCalled();
  });

  it("does nothing for a layer without a highlight", () => {
    const map = createMap({ links: { type: "line", paint: {} } });
    expect(() => syncHoverLayers(map, "links")).not.toThrow();
    expect(() => syncHoverLayers(null, "links")).not.toThrow();
    expect(map.setPaintProperty).not.toHaveBeenCalled();
  });
});

describe("applyHoverTheme", () => {
  it("recolours line and circle highlights", () => {
    const map = createMap({
      "zones-hover-halo": { type: "line", paint: {} },
      "zones-hover": { type: "line", paint: {} },
      "stations-hover-halo": { type: "circle", paint: {} },
      "stations-hover": { type: "circle", paint: {} },
    });

    applyHoverTheme(map, "zones", "dark");
    applyHoverTheme(map, "stations", "dark");

    expect(map.store["zones-hover-halo"].paint["line-color"]).toEqual(highlightColour("halo", "dark"));
    expect(map.store["zones-hover"].paint["line-color"]).toEqual(highlightColour("core", "dark"));
    expect(map.store["stations-hover-halo"].paint["circle-stroke-color"]).toEqual(
      highlightColour("halo", "dark")
    );
    expect(map.store["stations-hover"].paint["circle-stroke-color"]).toEqual(
      highlightColour("core", "dark")
    );
  });

  it("ignores layers that are not on the map", () => {
    const map = createMap();
    expect(() => applyHoverTheme(map, "missing", "dark")).not.toThrow();
    expect(map.setPaintProperty).not.toHaveBeenCalled();
  });
});
