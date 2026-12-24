import { ArtifactFilter } from "@artiflow/contract"
import { RegistryProvider } from "@effect/atom-react"
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  parseSearchWith,
  RouterProvider,
  stringifySearchWith,
} from "@tanstack/react-router"
import { Schema } from "effect"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { FullPageNotice } from "./components.tsx"
import { OwnerArea } from "./OwnerArea.tsx"
import { ArtifactPage } from "./pages/ArtifactPage.tsx"
import { ArtifactsPage } from "./pages/ArtifactsPage.tsx"
import { ConnectPage } from "./pages/ConnectPage.tsx"
import { TokensPage } from "./pages/TokensPage.tsx"
import "./styles.css"

const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: () => (
    <FullPageNotice title="There is no page here">Check the address and try again.</FullPageNotice>
  ),
  errorComponent: () => <FullPageNotice title="Something went wrong">Reload the page to try again.</FullPageNotice>,
})

const decodeFilter = Schema.decodeUnknownOption(ArtifactFilter)

/** Keeps every filter that is valid on its own, so one bad value in the address does not lose the others. */
const readFilter = (search: Record<string, unknown>): ArtifactFilter =>
  Object.assign(
    {},
    ...Object.keys(ArtifactFilter.fields).flatMap((name) => {
      const value = search[name]
      if (value === undefined || value === "") return []
      const decoded = decodeFilter({ [name]: value })
      return decoded._tag === "Some" ? [decoded.value] : []
    }),
  )

const artifactsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  validateSearch: readFilter,
  component: () => (
    <OwnerArea>
      <ArtifactsPage />
    </OwnerArea>
  ),
})

const tokensRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/tokens",
  component: () => (
    <OwnerArea>
      <TokensPage />
    </OwnerArea>
  ),
})

const connectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/connect",
  validateSearch: (search: Record<string, unknown>): { readonly user_code?: string } =>
    typeof search["user_code"] === "string" ? { user_code: search["user_code"] } : {},
  component: () => (
    <OwnerArea>
      <ConnectPage />
    </OwnerArea>
  ),
})

const artifactRoute = createRoute({ getParentRoute: () => rootRoute, path: "/a/$id", component: ArtifactPage })

const router = createRouter({
  // The default reads values as JSON, which would turn the code "23E45678" or the branch "1.0" into a number.
  parseSearch: parseSearchWith((value) => value),
  stringifySearch: stringifySearchWith(String),
  routeTree: rootRoute.addChildren([artifactsRoute, tokensRoute, connectRoute, artifactRoute]),
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const container = document.getElementById("root")
if (container === null) throw new Error("The page has no #root element")
createRoot(container).render(
  <StrictMode>
    <RegistryProvider>
      <RouterProvider router={router} />
    </RegistryProvider>
  </StrictMode>,
)
