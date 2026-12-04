import {
  DEFAULT_LABEL_ZOOM_LEVEL,
  areLabelsEnabled,
  hasLabelToggle,
  labelLayerId,
  labelToggleChanges,
  syncLabelLayer,
} from "./layerLabels";

/**
 * Minimal map stand-in: layers is a map of id -> { visibility }.
 */
function makeMap({ zoom = 14, layers = {}, features = [{ geometry: { type: "Point" } }] } = {}) {
  const state = { ...layers };
  return {
    state,
    getZoom: jest.fn(() => zoom),
    getLayer: jest.fn((id) => (state[id] ? { id } : undefined)),
    getLayoutProperty: jest.fn((id, prop) => (prop === "visibility" ? state[id]?.visibility : undefined)),
    setLayoutProperty: jest.fn((id, prop, value) => {
      if (prop === "visibility") state[id] = { ...state[id], visibility: value };
    }),
    querySourceFeatures: jest.fn(() => features),
    addLayer: jest.fn((spec) => {
      state[spec.id] = { visibility: spec.layout?.visibility ?? "visible", spec };
    }),
  };
}

describe("labelLayerId", () => {
  it("adds the -label suffix", () => {
    expect(labelLayerId("stations")).toBe("stations-label");
  });
});

describe("areLabelsEnabled", () => {
  it("defaults to on", () => {
    expect(areLabelsEnabled(undefined)).toBe(true);
    expect(areLabelsEnabled({})).toBe(true);
  });

  it("uses labelsVisibleByDefault when the toggle hasn't been touched", () => {
    expect(areLabelsEnabled({ labelsVisibleByDefault: false })).toBe(false);
  });

  it("prefers the toggle over the default", () => {
    expect(areLabelsEnabled({ labelsVisibleByDefault: false, labelsVisible: true })).toBe(true);
    expect(areLabelsEnabled({ labelsVisibleByDefault: true, labelsVisible: false })).toBe(false);
  });
});

describe("hasLabelToggle", () => {
  it("is shown for labelled layers by default", () => {
    expect(hasLabelToggle({ shouldHaveLabel: true })).toBe(true);
  });

  it("is not shown for layers without labels", () => {
    expect(hasLabelToggle({})).toBe(false);
    expect(hasLabelToggle(undefined)).toBe(false);
  });

  it("can be turned off with switchableLabels", () => {
    expect(hasLabelToggle({ shouldHaveLabel: true, switchableLabels: false })).toBe(false);
  });
});

describe("labelToggleChanges", () => {
  it("doesn't count layers seen for the first time as changed", () => {
    const { changed, next } = labelToggleChanges({}, { a: { shouldHaveLabel: true } });
    expect(changed).toEqual([]);
    expect(next).toEqual({ a: true });
  });

  it("reports layers whose setting changed", () => {
    const { changed, next } = labelToggleChanges(
      { a: true, b: true },
      {
        a: { shouldHaveLabel: true, labelsVisible: false },
        b: { shouldHaveLabel: true, labelsVisible: true },
      }
    );
    expect(changed).toEqual(["a"]);
    expect(next).toEqual({ a: false, b: true });
  });

  it("ignores layers without labels", () => {
    const { changed, next } = labelToggleChanges({}, { a: { labelsVisible: false } });
    expect(changed).toEqual([]);
    expect(next).toEqual({});
  });
});

describe("syncLabelLayer", () => {
  it("does nothing without a map", () => {
    expect(() => syncLabelLayer(null, "a", {})).not.toThrow();
  });

  it("hides labels at or below the label zoom level", () => {
    const map = makeMap({ zoom: 10, layers: { a: {}, "a-label": { visibility: "visible" } } });
    syncLabelLayer(map, "a", { labelZoomLevel: 10 });
    expect(map.setLayoutProperty).toHaveBeenCalledWith("a-label", "visibility", "none");
  });

  it("falls back to the default label zoom level", () => {
    const map = makeMap({
      zoom: DEFAULT_LABEL_ZOOM_LEVEL,
      layers: { a: {}, "a-label": { visibility: "visible" } },
    });
    syncLabelLayer(map, "a", {});
    expect(map.setLayoutProperty).toHaveBeenCalledWith("a-label", "visibility", "none");
  });

  it("hides labels when the user has turned them off", () => {
    const map = makeMap({ layers: { a: {}, "a-label": { visibility: "visible" } } });
    syncLabelLayer(map, "a", { labelsVisible: false });
    expect(map.setLayoutProperty).toHaveBeenCalledWith("a-label", "visibility", "none");
  });

  it("hides labels when the parent layer is hidden", () => {
    const map = makeMap({
      layers: { a: { visibility: "none" }, "a-label": { visibility: "visible" } },
    });
    syncLabelLayer(map, "a", { labelsVisible: true });
    expect(map.setLayoutProperty).toHaveBeenCalledWith("a-label", "visibility", "none");
  });

  it("doesn't create a label layer while labels are off", () => {
    const map = makeMap({ layers: { a: {} } });
    syncLabelLayer(map, "a", { labelsVisible: false });
    expect(map.addLayer).not.toHaveBeenCalled();
    expect(map.setLayoutProperty).not.toHaveBeenCalled();
  });

  it("shows an existing hidden label layer when allowed", () => {
    const map = makeMap({ layers: { a: {}, "a-label": { visibility: "none" } } });
    syncLabelLayer(map, "a", { labelsVisible: true });
    expect(map.setLayoutProperty).toHaveBeenCalledWith("a-label", "visibility", "visible");
    expect(map.addLayer).not.toHaveBeenCalled();
  });

  it("creates the label layer the first time it's needed", () => {
    const map = makeMap({ layers: { a: {} } });
    syncLabelLayer(map, "a", { sourceLayer: "zones" });
    expect(map.querySourceFeatures).toHaveBeenCalledWith("a", { sourceLayer: "zones" });
    expect(map.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "a-label",
        type: "symbol",
        source: "a",
        "source-layer": "zones",
        layout: expect.objectContaining({
          "text-field": ["get", "name"],
          "symbol-placement": "point",
        }),
        paint: expect.objectContaining({
          "text-opacity": ["case", expect.any(Array), 0, 1],
        }),
      })
    );
  });

  it("places labels along lines for line features", () => {
    const map = makeMap({ layers: { a: {} }, features: [{ geometry: { type: "MultiLineString" } }] });
    syncLabelLayer(map, "a", {});
    expect(map.addLayer.mock.calls[0][0].layout["symbol-placement"]).toBe("line");
  });

  it("labels null features too when labelNulls is set", () => {
    const map = makeMap({ layers: { a: {} } });
    syncLabelLayer(map, "a", { labelNulls: true });
    expect(map.addLayer.mock.calls[0][0].paint["text-opacity"]).toBe(1);
  });

  it("waits for source features before creating the layer", () => {
    const map = makeMap({ layers: { a: {} }, features: [] });
    syncLabelLayer(map, "a", {});
    expect(map.addLayer).not.toHaveBeenCalled();
  });
});
