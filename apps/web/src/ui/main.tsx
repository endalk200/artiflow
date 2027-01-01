import { ArtifactFilter } from "@artiflow/contract"
import { RegistryProvider } from "@effect/atom-react"
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  stringifySearchWith,
} from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { FullPageNotice } from "./components.tsx"
import { OwnerArea } from "./OwnerArea.tsx"
import { ArtifactPage } from "./pages/ArtifactPage.tsx"
import { ArtifactsPage } from "./pages/ArtifactsPage.tsx"
import { ConnectPage } from "./pages/ConnectPage.tsx"
import { StoragePage } from "./pages/StoragePage.tsx"
import { TokensPage } from "./pages/TokensPage.tsx"
import { parseSearch, readSearch } from "./readSearch.ts"
import { StorageFilter } from "./storage.ts"
import "./styles.css"

const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: () => (
    <FullPageNotice title="There is no page here">Check the address and try again.</FullPageNotice>
  ),
  errorComponent: () => <FullPageNotice title="Something went wrong">Reload the page to try again.</FullPageNotice>,
})

const artifactsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  validateSearch: readSearch(ArtifactFilter),
  component: () => (
    <OwnerArea>
      <ArtifactsPage />
    </OwnerArea>
  ),
})

const storageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/storage",
  validateSearch: readSearch(StorageFilter),
  component: () => (
    <OwnerArea>
      <StoragePage />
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
  parseSearch,
  stringifySearch: stringifySearchWith(String),
  routeTree: rootRoute.addChildren([artifactsRoute, storageRoute, tokensRoute, connectRoute, artifactRoute]),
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
