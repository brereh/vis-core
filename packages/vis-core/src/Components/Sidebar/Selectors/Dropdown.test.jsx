import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dropdown } from "Components/Sidebar/Selectors/Dropdown";
import { FilterContext } from "contexts";
import { DockedLayoutContext } from "contexts/DockedLayoutContext";

jest.mock("maplibre-gl", () => ({
  Map: jest.fn(() => ({
    on: jest.fn(),
    off: jest.fn(),
    remove: jest.fn(),
    addLayer: jest.fn(),
    setStyle: jest.fn(),
    flyTo: jest.fn(),
  })),
}));
const createMockFilterContext = (initialState = {}) => ({
  state: initialState,
  dispatch: jest.fn(),
});

const fakeFunction = jest.fn();
const props = {
  filter: {
    values: {
      values: [
        {
          displayValue: "displayValue",
          paramValue: "paramValue",
          isValid: "isValid",
          isHidden: false,
        },
      ],
      shouldBeBlankOnInit: "shouldBeBlankOnInit",
    },
    id: "id",
  },
};

describe("Dropdown component test", () => {
  let mockFilterContext = createMockFilterContext();
  it("Click on the select", async () => {
    render(
      <FilterContext.Provider value={mockFilterContext}>
        <Dropdown {...props} onChange={fakeFunction} />
      </FilterContext.Provider>
    );
    // Select
    const select = screen.getByRole("combobox");
    userEvent.click(select);
    await waitFor(async () => {
      const options = screen.getAllByRole("option");
      options.forEach((option, index) => {});
      await userEvent.click(options[0]);
    });
    expect(screen.getByText(/displayValue/)).toBeInTheDocument();
    // Not multiselect
    expect(screen.queryByText("All")).not.toBeInTheDocument();
  });
  it("Test the component with a multiselect and click on the All button", async () => {
    const propsMultiselect = {
      filter: {
        ...props.filter,
        id: "testFilter",
        multiSelect: true,
        values: {
          values: [
            {
              paramValue: "first",
              displayValue: "First Option",
              isHidden: false,
            },
            {
              paramValue: "second",
              displayValue: "Second Option",
              isHidden: false,
            },
            {
              paramValue: "third",
              displayValue: "Third Option",
              isHidden: false,
            },
          ],
        },
      },
    };

    // Initial state with some options selected
    const filterState = { testFilter: ["first"] };
    mockFilterContext = createMockFilterContext(filterState);

    render(
      <FilterContext.Provider value={mockFilterContext}>
        <Dropdown {...propsMultiselect} onChange={fakeFunction} />
      </FilterContext.Provider>
    );

    // Open the select
    const select = screen.getByRole("combobox");
    await userEvent.click(select);

    // Try to find the 'All' option in different ways.
    let allOption;
    try {
      allOption = screen.getByRole("option", { name: "All" });
    } catch (e) {
      console.log("Can't find 'All' by role");
      allOption = screen.getByText("All");
    }

    await userEvent.click(allOption);

    // Check that onChange has been called
    await waitFor(() => {
      expect(fakeFunction).toHaveBeenCalled();
    });
  });

  it("removes a deselected value's chip in the docked layout", async () => {
    const filter = {
      ...props.filter,
      id: "dockedMulti",
      multiSelect: true,
      values: {
        values: [
          { paramValue: "first", displayValue: "First Option", isHidden: false },
          { paramValue: "second", displayValue: "Second Option", isHidden: false },
        ],
      },
    };
    const docked = { calloutSlot: null, setSelection: jest.fn() };
    const renderWith = (value) => (
      <DockedLayoutContext.Provider value={docked}>
        <FilterContext.Provider value={createMockFilterContext({ dockedMulti: value })}>
          <Dropdown filter={filter} onChange={jest.fn()} />
        </FilterContext.Provider>
      </DockedLayoutContext.Provider>
    );

    const { rerender } = render(renderWith(["first", "second"]));
    expect(screen.getByText("Second Option")).toBeInTheDocument();

    rerender(renderWith(["first"]));
    await waitFor(() => expect(screen.queryByText("Second Option")).not.toBeInTheDocument());
    expect(screen.getByText("First Option")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove First Option" })).toBeInTheDocument();
  });

  it("names its input after the filter, for screen readers", () => {
    render(
      <FilterContext.Provider value={createMockFilterContext()}>
        <Dropdown filter={{ ...props.filter, filterName: "Time period" }} onChange={jest.fn()} />
      </FilterContext.Provider>
    );
    expect(screen.getByRole("combobox", { name: "Time period" })).toBeInTheDocument();
  });

  it("shows the selected value of a single select in the docked layout", () => {
    const filter = {
      ...props.filter,
      id: "dockedSingle",
      filterName: "Time period",
      values: {
        values: [
          { paramValue: "am", displayValue: "AM peak hour", isHidden: false },
          { paramValue: "pm", displayValue: "PM peak hour", isHidden: false },
        ],
      },
    };
    render(
      <DockedLayoutContext.Provider value={{ calloutSlot: null, setSelection: jest.fn() }}>
        <FilterContext.Provider value={createMockFilterContext({ dockedSingle: "am" })}>
          <Dropdown filter={filter} onChange={jest.fn()} />
        </FilterContext.Provider>
      </DockedLayoutContext.Provider>
    );
    expect(screen.getByText("AM peak hour")).toBeInTheDocument();
  });
});
