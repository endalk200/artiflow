import type { ArtifactId, FilePath, RevisionNumber } from "./models.ts"

/** Ends with a slash because the RPC client always adds one. */
export const RPC_PATH = "/api/rpc/"

/** The client id a CLI uses for device login. The part after the prefix is the name the owner sees. */
export const CLI_CLIENT_PREFIX = "artiflow-cli:"

const encodePath = (path: string): string => path.split("/").map(encodeURIComponent).join("/")

export const artifactLinkPath = (id: ArtifactId): string => `/a/${id}`

/** Without a revision, the content link always serves the latest one. */
export const contentLinkPath = (id: ArtifactId, revision?: RevisionNumber): string =>
  revision === undefined ? `/c/${id}/` : `/c/${id}@${revision}/`

export const contentFilePath = (id: ArtifactId, path: FilePath, revision?: RevisionNumber): string =>
  `${contentLinkPath(id, revision)}${encodePath(path)}`

export const uploadPath = (id: ArtifactId, revision: RevisionNumber, path: FilePath): string =>
  `/api/uploads/${id}/${revision}/${encodePath(path)}`
