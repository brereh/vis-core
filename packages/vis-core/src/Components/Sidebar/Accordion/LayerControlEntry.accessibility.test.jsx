import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { LayerControlEntry } from "Components/Sidebar/Accordion/LayerControlEntry";
import { AppContext, MapContext, PageContext } from "contexts";

jest.mock("maplibre-gl", () => ({
  Map: jest.fn(() => ({
    on: jest.fn(),
    off: jest.fn(),
    remove: jest.fn(),
  })),
}));

const map = {
  getLayer: jest.fn(() => true),
  getPaintProperty: jest.fn(() => 0.5),
  setPaintProperty: jest.fn(),
  getLayoutProperty: jest.fn(() => "visible"),
  setLayoutProperty: jest.fn(),
  getZoom: jest.fn(() => 14),
  querySourceFeatures: jest.fn(() => []),
  addLayer: jest.fn(),
};

const state = {
  visualisations: {},
  leftVisualisations: {},
  layers: { stations: { shouldHaveLabel: true, labelsVisible: true } },
};

describe("LayerControlEntry accessibility", () => {
  it("has no axe violations in the Show labels control", async () => {
    render(
      <MapContext.Provider value={{ state, dispatch: jest.fn() }}>
        <PageContext.Provider value={{ config: { filters: [] }, pageName: "Stations" }}>
          <AppContext.Provider value={{ defaultBands: [] }}>
            <LayerControlEntry
              layer={{ id: "stations", type: "circle", layout: {}, metadata: {} }}
              maps={[map]}
              state={state}
              handleColorChange={jest.fn()}
              handleClassificationChange={jest.fn()}
              handleCustomBandsChange={jest.fn()}
            />
          </AppContext.Provider>
        </PageContext.Provider>
      </MapContext.Provider>
    );

    const checkbox = screen.getByRole("checkbox", { name: "Show labels" });
    expect(await axe(checkbox.parentElement)).toHaveNoViolations();
  });
});
