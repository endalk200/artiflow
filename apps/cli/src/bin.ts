#!/usr/bin/env node
import { NodeHttpClient, NodeRuntime, NodeServices } from "@effect/platform-node"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import { RpcSerialization } from "effect/rpc"
import packageJson from "../package.json" with { type: "json" }
import { artiflow } from "./commands.ts"
import { Connections } from "./Connection.ts"

const MainLayer = Connections.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeHttpClient.layerNodeHttp, RpcSerialization.layerJson)),
)

artiflow.pipe(
  Command.run({ version: packageJson.version }),
  Effect.scoped,
  Effect.provide(MainLayer),
  NodeRuntime.runMain,
)
