import { useCallback, useEffect, useMemo, useState, useContext } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import { ThemeProvider, createGlobalStyle } from "styled-components";
import { PageSwitch } from "Components/PageSwitch";
import { HomePage } from "Components/HomePage";
import { Navbar } from "Components/Navbar";
import { CookieBanner } from "Components/CookieBanner";
import { Login } from "Components/Login";
import { Unauthorized } from "Components/Login/Unauthorised";
import { NotFound } from "Components/NotFoundPage/NotFoundPage";
import { AdminPage } from "Components/AdminPage";
import { AppContext, AuthProvider, ErrorContext, ErrorProvider, useAuth } from "contexts";
import { Dashboard } from "layouts";
import { api } from "services";
import { loadBands, normaliseStartupError } from "utils";
import { isAppAdmin, isAppSuperuser } from "utils/auth";
import { buildNavbarLinks } from "utils/nav";
import { brandTokens, mergeThemeWithBrandDefaults } from "../../defaults";
import { errorActionTypes } from "../../reducers";
import { composeHOCs, withRoleValidation, withTermsOfUse, withWarning } from "hocs";

const BrandGlobalStyles = createGlobalStyle`
  @font-face {
    font-family: "Korto";
    src: url("/fonts/Korto-Medium.otf") format("opentype");
    font-weight: 500;
    font-style: normal;
    font-display: swap;
  }

  @font-face {
    font-family: "Korto";
    src: url("/fonts/Korto-Bold.otf") format("opentype");
    font-weight: 700;
    font-style: normal;
    font-display: swap;
  }

  :root {
    --app-navbar-height: 75px;
    --app-overlay-top-offset: 85px;

    --palette-navy: ${brandTokens.palette.navy};
    --palette-teal: ${brandTokens.palette.teal};
    --palette-pale-teal: ${brandTokens.palette.paleTeal};
    --palette-white: ${brandTokens.palette.white};
    --palette-grey: ${brandTokens.palette.grey};
    --palette-mid-grey: ${brandTokens.palette.midGrey};
    --palette-pale-grey: ${brandTokens.palette.paleGrey};
    --palette-bottom-grey: ${brandTokens.palette.bottomGrey};
    --text-icon: ${brandTokens.palette.textIcon};

    --radius-xxs: ${brandTokens.radii.xxs};
    --radius-xs: ${brandTokens.radii.xs};
    --radius-sm: ${brandTokens.radii.sm};
    --radius-lg: ${brandTokens.radii.lg};
    --radius-pill-lg: ${brandTokens.radii.pillLg};
    --radius-pill-sm: ${brandTokens.radii.pillSm};

    --font-family-base: ${brandTokens.fonts.base};
    --font-sans: "Open Sans", "Segoe UI", Arial, sans-serif;
  }

  html,
  body {
    max-width: 100%;
    overflow-x: hidden;
  }

  body {
    margin: 0;
    font-family: var(--font-family-base);
    color: var(--text-icon);
    background: var(--palette-white);
  }

  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    font-family: "Korto", "Open Sans", "Segoe UI", Arial, sans-serif;
    color: var(--text-icon);
  }

  p,
  a,
  ul > li,
  ol > li,
  li,
  .copy {
    font-family: var(--font-sans);
    font-weight: 400;
    font-size: 16px;
    line-height: 24px;
    color: var(--text-icon);
  }

  a:hover {
    color: var(--palette-teal);
  }

  .copy-sm {
    font-size: 16px;
    line-height: 24px;
  }

  .copy-semibold {
    font-weight: 600;
  }

  .skip-link {
    position: absolute;
    left: -999px;
    top: auto;
    width: 1px;
    height: 1px;
    overflow: hidden;
    z-index: 1000;
    background: var(--palette-teal);
    color: var(--palette-navy);
    padding: 8px 16px;
    border-radius: var(--radius-pill-lg);
  }

  .skip-link:focus {
    left: 16px;
    top: 16px;
    width: auto;
    height: auto;
    outline: 2px solid var(--palette-navy);
  }

  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
    }
  }
`;

/**
 * Provides AppContext with the role-dependent parts of the config (admin-only pages and
 * the Admin nav link) derived from the current user's roles. It sits inside AuthProvider
 * and re-derives whenever the auth token changes, so logging in or out updates the
 * navbar without a page reload — BaseApp itself does not re-render on login/logout.
 *
 * @param {Object} props
 * @param {Object} props.appConfig - The loaded app config
 * @param {string} props.appName - The application name
 * @param {boolean} props.isAuthRequired - Whether the app requires authentication
 * @param {React.ReactNode} props.children - The app content
 * @returns {JSX.Element} The AppContext provider
 */
function RoleAwareAppContextProvider({ appConfig, staticConfig, appName, isAuthRequired, children }) {
  // Role checks read the token cookie; `token` is the dependency that signals it changed.
  const { token } = useAuth();

  const contextValue = useMemo(() => {
    if (!appConfig) {
      // Before the full load (e.g. on /login), use the app's own config file so its
      // branding (loginText, loginLogoImage…) applies. No pages or links yet.
      return {
        ...(staticConfig ?? {}),
        appName,
        title: staticConfig?.title ?? appName,
        appPages: [],
        adminPage: null,
        navbarLinks: [],
        authenticationRequired: isAuthRequired,
      };
    }
    const normalisedAppName = (appName || "").toLowerCase();
    const isAdmin = !isAuthRequired || isAppAdmin(normalisedAppName) || isAppSuperuser(normalisedAppName);
    // Filter visible app pages based on role authorization
    const visibleAppPages = (appConfig.appPages ?? []).filter(
      (page) => !page.adminOnly || isAdmin,
    );

  // Pre-compute the complete list of renderable navigation links
    const navbarLinks = buildNavbarLinks({
      ...appConfig,
      appPages: visibleAppPages,
    });

    if (appConfig.adminPage && isAdmin) {
      navbarLinks.splice(1, 0, {
        label: "Admin",
        url: "/admin",
      });
    }

    return {
      ...appConfig,
      appPages: visibleAppPages,
      navbarLinks,
    };
  }, [appConfig, staticConfig, appName, isAuthRequired, token]);

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );

}

/**
 * Base application component that can be used across all TfN apps.
 * Handles dynamic config loading, routing, and authentication.
 *
 * @param {Object} props
 * @param {Object} props.theme - Styled-components theme object
 * @param {Function} props.configLoader - Function that returns config modules
 * @param {Function} props.bandsLoader - Function that returns bands modules
 * @param {string} props.appName - The application name (from VITE_APP_NAME env variable)
 * @param {string} [props.appCssClass="App"] - Optional CSS class for the app wrapper
 * @param {JSX.Element} [props.customRoutes=null] - Optional additional Route components to inject into the router
 * @param {Function} [props.customProviders=null] - Optional function that wraps the app content with custom context providers
 * @param {JSX.Element} [props.beforeDashboard=null] - Optional content to render before the Dashboard component
 * @param {JSX.Element} [props.afterDashboard=null] - Optional content to render after the Dashboard component
 * @returns {JSX.Element} The rendered application component
 */
function BaseAppContent({
  theme,
  configLoader,
  bandsLoader,
  appName,
  appCssClass = "App",
  customRoutes = null,
  customProviders = null,
  beforeDashboard = null,
  afterDashboard = null,
}) {

  const [appConfig, setAppConfig] = useState(null);
  // The app's own config file, loaded once per app and available on public routes too.
  const [staticConfig, setStaticConfig] = useState(null);
  const [staticConfigError, setStaticConfigError] = useState(null);
  const effectiveTheme = useMemo(() => mergeThemeWithBrandDefaults(theme),[theme]);
  const { dispatch } = useContext(ErrorContext);
  const location = useLocation();

  const isPublicRoute =
    location.pathname === "/login" ||
    location.pathname === "/unauthorized";

  const isAuthRequired =
    appConfig?.authenticationRequired ?? true;

  // Keep hooks above the conditional returns below.
  const HomePageWithRoleValidation = useMemo(
    () =>
      isAuthRequired
        ? withRoleValidation(HomePage)
        : HomePage,
    [isAuthRequired],
  );

  const NotFoundWithRoleValidation = useMemo(
    () =>
      isAuthRequired
        ? withRoleValidation(NotFound)
        : NotFound,
    [isAuthRequired],
  );

  const AdminPageWithAuth = useMemo(
    () =>
      isAuthRequired
        ? withRoleValidation(AdminPage, { adminOnly: true })
        : AdminPage,
    [isAuthRequired],
  );

  const pageRoutes = useMemo(() => {
    if (!appConfig) {
      return null;
    }

    return (appConfig.appPages ?? []).map((page) => {
      const PageComponent = isAuthRequired
        ? withRoleValidation(PageSwitch, {
            adminOnly: page.adminOnly ?? false,
          })
        : PageSwitch;

      const WrappedPageComponent = composeHOCs(
        withWarning,
        withTermsOfUse,
      )(PageComponent);

      return (
        <Route
          key={page.pageName}
          path={page.url}
          element={<WrappedPageComponent pageConfig={page} />}
        />
      );
    });
  }, [appConfig, isAuthRequired]);

  const reportStartupError = useCallback(
    (error) => {
      console.error("Failed to load app configuration:", error);
      dispatch({ type: errorActionTypes.SET_ERROR, payload: normaliseStartupError(error) });
    },
    [dispatch]
  );

  // 1. Load the app's own config file. It is bundled with the app, so this makes no API
  //    calls and runs on every route, including /login.
  //    Uses import.meta.glob (via configLoader) so Vite bundles all possible configs.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!appName) throw new Error("appName prop is required");
      const configPath = `./configs/${appName}/appConfig.js`;
      const loadModule = configLoader()[configPath];
      if (!loadModule) throw new Error(`Config not found for app: ${appName}`);
      const configModule = await loadModule();
      return configModule.appConfig;
    };
    setStaticConfigError(null);
    load()
      .then((config) => { if (!cancelled) setStaticConfig(config); })
      .catch((error) => { if (!cancelled) setStaticConfigError(error); });
    return () => { cancelled = true; };
  }, [appName, configLoader]);

  // 2. Complete the config: bands and the API schema. Only off public routes, so /login is
  //    never blocked by API calls, and only once.
  useEffect(() => {
    if (isPublicRoute || appConfig) return;
    if (staticConfigError) {
      reportStartupError(staticConfigError);
      return;
    }
    if (!staticConfig) return;

    let cancelled = false;
    const complete = async () => {
      // Uses the shared loader, which is tolerant and returns [] if the module
      // is missing/invalid/throws.
      const bands = await loadBands({
        bandModules: bandsLoader(),
        bandsPath: `./configs/${appName}/bands.js`,
        appName,
      });
      const apiSchema = await api.metadataService.getSwaggerFile();

      // This lets apps configure the Admin page via the template without polluting appPages.
      const adminPageEntry = staticConfig.appPages?.find((page) => page.type === "AdminPage");
      const filteredAppPages = staticConfig.appPages?.filter((page) => page.type !== "AdminPage") ?? [];

      return {
        ...staticConfig,
        appPages: filteredAppPages,
        adminPage: adminPageEntry?.config ?? staticConfig.adminPage ?? null,
        apiSchema,
        defaultBands: bands,
        authenticationRequired: staticConfig.authenticationRequired ?? true,
      };
    };
    complete()
      .then((config) => { if (!cancelled) setAppConfig(config); })
      .catch((error) => { if (!cancelled) reportStartupError(error); });
    return () => { cancelled = true; };
  }, [isPublicRoute, appConfig, staticConfig, staticConfigError, appName, bandsLoader, reportStartupError]);

  // Define public routes once and reuse them in both route sets.
  const publicRoutes = (
    <>
      <Route path="/login" element={<Login />} />
      <Route path="/unauthorized" element={<Unauthorized />} />
    </>
  );

  let routeContent;
  if (isPublicRoute) {
    routeContent = <Routes>{publicRoutes}</Routes>;
  } else if (!appConfig) {
    routeContent = <div>Loading...</div>;
  } else {
    const standardRoutes = (
      <>
        {publicRoutes}
        <Route path="/" element={<HomePageWithRoleValidation />} />

        {appConfig.adminPage && ( <Route path="/admin" element={<AdminPageWithAuth />} />
        )}

        {pageRoutes}
        {customRoutes}

        <Route path="*" element={<NotFoundWithRoleValidation />} />
      </>
    );
    routeContent = <Routes>{standardRoutes}</Routes>;
  }

  const showAppLayout = isPublicRoute || Boolean(appConfig);

  const sharedContent = showAppLayout ? (
    <RoleAwareAppContextProvider
      appConfig={appConfig}
      staticConfig={staticConfig}
      appName={appName}
      isAuthRequired={isAuthRequired}
    >
      {beforeDashboard}
      <Navbar />
      <CookieBanner />
      <Dashboard>{routeContent}</Dashboard>
      {afterDashboard}
    </RoleAwareAppContextProvider>
    ): (
    <>
      <CookieBanner />
      {routeContent}
    </>
  );

  const appContent = (
    <div className={appCssClass}>
      <ThemeProvider theme={effectiveTheme}>
        <BrandGlobalStyles />
        {sharedContent}
      </ThemeProvider>
    </div>
  );

  if (customProviders && showAppLayout) {
    return customProviders(appContent);
  }

  return appContent;
}

export function BaseApp(props) {
  return (
    <ErrorProvider>
      <AuthProvider>
        <BaseAppContent {...props} />
      </AuthProvider>
    </ErrorProvider>
  );
}