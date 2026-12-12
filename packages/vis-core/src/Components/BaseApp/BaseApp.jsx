import { useEffect, useMemo, useState, useContext } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import { ThemeProvider, createGlobalStyle, css } from "styled-components";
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

// TfN's brand font. Apps that don't ship it set `brandFonts: false` in their theme, so the
// browser never requests the files (a missing file is answered with index.html and fails).
const brandFontFaces = css`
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
`;

const BrandGlobalStyles = createGlobalStyle`
  ${({ theme }) => (theme?.brandFonts === false ? "" : brandFontFaces)}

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
/** App config keys passed to public pages (sign-in, unauthorised) before the full config loads. */
const PUBLIC_CONFIG_KEYS = [
  "title",
  "loginLogoImage",
  "loginLogoAlt",
  "loginText",
  "showCookieBanner",
  "footer",
];

function RoleAwareAppContextProvider({ appConfig, publicConfig = null, appName, isAuthRequired, children }) {
  // Role checks read the token cookie; `token` is the dependency that signals it changed.
  const { token } = useAuth();

  const contextValue = useMemo(() => {
    if (!appConfig) {
      return {
        ...publicConfig,
        appName,
        title: publicConfig?.title ?? appName,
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
  }, [appConfig, publicConfig, appName, isAuthRequired, token]);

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
  // Keys from the app config that public pages (sign-in) can use before anyone signs in.
  const [publicConfig, setPublicConfig] = useState(null);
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

  useEffect(() => {
    /**
     * Dynamically imports the appConfig based on the provided appName.
     * Uses import.meta.glob to ensure Vite bundles all possible configs in production.
     * @function loadAppConfig
     * @async
     */

    if (isPublicRoute) {
      // The full config also fetches the API schema, which needs a signed-in user. Public pages
      // read only static keys from the config module: the sign-in branding and the cookie banner.
      const loadPublicConfig = async () => {
        try {
          const load = configLoader()?.[`./configs/${appName}/appConfig.js`];
          const config = load ? (await load()).appConfig : null;
          if (!config) return;
          setPublicConfig(
            Object.fromEntries(
              PUBLIC_CONFIG_KEYS.filter((key) => key in config).map((key) => [key, config[key]])
            )
          );
        } catch {
          // Public pages fall back to their defaults.
        }
      };
      loadPublicConfig();
      return;
    }

    const loadAppConfig = async () => {
      try {
        if (!appName) {
          throw new Error("appName prop is required");
        }

        // Get config modules from the app-specific loader
        const configModules = configLoader();
        const bandModules = bandsLoader();

        const configPath = `./configs/${appName}/appConfig.js`;
        const bandsPath = `./configs/${appName}/bands.js`;

        if (!configModules[configPath]) {
          throw new Error(`Config not found for app: ${appName}`);
        }

        const configModule = await configModules[configPath]();
        const initialAppConfig = configModule.appConfig;

        // Load bands with fallback logic.
        // Uses the shared loader, which is tolerant and returns [] if the module
        // is missing/invalid/throws.
        const bands = await loadBands({ bandModules, bandsPath, appName });

        const apiSchema = await api.metadataService.getSwaggerFile();
        const authenticationRequired = initialAppConfig.authenticationRequired ?? true;
        // This lets apps configure it via the template without polluting appPages.
        const adminPageEntry = initialAppConfig.appPages?.find((page) => page.type === "AdminPage");

        const filteredAppPages = initialAppConfig.appPages?.filter((page) => page.type !== "AdminPage") ?? [];

        setAppConfig({
          ...initialAppConfig,
          appPages: filteredAppPages,
          adminPage:
            adminPageEntry?.config ??
            initialAppConfig.adminPage ??
            null,
          apiSchema,
          defaultBands: bands,
          authenticationRequired,
        });
      } catch (error) {
        console.error(
          "Failed to load app configuration:",
          error,
        );

        dispatch({
          type: errorActionTypes.SET_ERROR,
          payload: normaliseStartupError(error),
        });
      }
    };

    loadAppConfig();
  }, [appName, bandsLoader, configLoader, dispatch, isPublicRoute]);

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
      publicConfig={publicConfig}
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