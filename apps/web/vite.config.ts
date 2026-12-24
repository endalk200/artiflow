import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Builds only the user interface. Wrangler bundles the Worker and serves this build next to it.
export default defineConfig({
  plugins: [react(), tailwindcss()],
})
