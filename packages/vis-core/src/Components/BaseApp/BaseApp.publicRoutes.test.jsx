import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BaseApp } from "./BaseApp";

// Public routes (/login, /unauthorized) get the app's own config file, so app branding such as
// loginText applies there, without the API calls the rest of the app waits for.

jest.mock("maplibre-gl", () => ({ Map: jest.fn(), NavigationControl: jest.fn() }));

jest.mock("services", () => ({
  api: { metadataService: { getSwaggerFile: jest.fn(() => Promise.resolve({ paths: {} })) } },
}));

jest.mock("utils", () => ({
  ...jest.requireActual("utils"),
  loadBands: jest.fn(() => Promise.resolve([])),
}));

jest.mock("contexts", () => {
  const React = require("react");
  const mockDispatch = jest.fn();
  return {
    AppContext: React.createContext(undefined),
    ErrorContext: React.createContext({ dispatch: mockDispatch }),
    AuthProvider: ({ children }) => children,
    useAuth: () => ({ token: "" }),
    ErrorProvider: ({ children }) => children,
    __mockDispatch: mockDispatch,
  };
});
const { __mockDispatch: mockDispatch } = jest.requireMock("contexts");

// Stand-in for Login that shows the branding it receives from AppContext.
jest.mock("Components/Login", () => {
  const React = require("react");
  return {
    Login: () => {
      const appContext = React.useContext(require("contexts").AppContext);
      return <div>{appContext?.loginText ?? "Default login text"}</div>;
    },
  };
});
jest.mock("Components/Login/Unauthorised", () => ({ Unauthorized: () => <div>Unauthorized</div> }));
jest.mock("Components/HomePage", () => ({ HomePage: () => <div>HomePage</div> }));
jest.mock("Components/Navbar", () => ({ Navbar: () => <div>Navbar</div> }));
jest.mock("Components/CookieBanner", () => ({ CookieBanner: () => null }));
jest.mock("Components/PageSwitch", () => ({ PageSwitch: () => <div>PageSwitch</div> }));
jest.mock("Components/NotFoundPage/NotFoundPage", () => ({ NotFound: () => <div>NotFound</div> }));
jest.mock("Components/AdminPage", () => ({ AdminPage: () => <div>AdminPage</div> }));
jest.mock("layouts", () => ({ Dashboard: ({ children }) => <div>{children}</div> }));
jest.mock("hocs", () => ({
  withRoleValidation: jest.fn((Component) => Component),
  withWarning: jest.fn((Component) => Component),
  composeHOCs: jest.fn(() => (Component) => Component),
  withTermsOfUse: jest.fn((Component) => Component),
}));

const { api } = jest.requireMock("services");

const appConfig = {
  title: "Test App",
  appPages: [],
  authenticationRequired: false,
  loginText: "Sign in to the test app",
};

const makeProps = (configModules) => ({
  theme: {},
  configLoader: () => configModules,
  bandsLoader: () => ({}),
  appName: "test-app",
  appCssClass: "App",
});

const renderAt = (path, props) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <BaseApp {...props} />
    </MemoryRouter>
  );

describe("BaseApp public routes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows the app's login branding on /login without calling the API", async () => {
    const loadConfig = jest.fn(() => Promise.resolve({ appConfig }));
    renderAt("/login", makeProps({ "./configs/test-app/appConfig.js": loadConfig }));

    expect(await screen.findByText("Sign in to the test app")).toBeInTheDocument();
    expect(loadConfig).toHaveBeenCalledTimes(1);
    expect(api.metadataService.getSwaggerFile).not.toHaveBeenCalled();
  });

  it("loads the config file once and the API schema once for the app", async () => {
    const loadConfig = jest.fn(() => Promise.resolve({ appConfig }));
    renderAt("/", makeProps({ "./configs/test-app/appConfig.js": loadConfig }));

    expect(await screen.findByText("HomePage")).toBeInTheDocument();
    expect(loadConfig).toHaveBeenCalledTimes(1);
    expect(api.metadataService.getSwaggerFile).toHaveBeenCalledTimes(1);
  });

  it("keeps /login usable when the config file is missing", async () => {
    renderAt("/login", makeProps({}));

    expect(await screen.findByText("Default login text")).toBeInTheDocument();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it("reports a missing config file once the user is in the app", async () => {
    renderAt("/", makeProps({}));

    await waitFor(() => expect(mockDispatch).toHaveBeenCalledTimes(1));
    expect(mockDispatch.mock.calls[0][0].payload.title).toBe("Application Error");
  });
});
