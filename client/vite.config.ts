import path from "path";
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    lib: {
      // index: the <spotify-player> element. stream: the same stream with no
      // element or styles, for a page that draws the track its own way.
      entry: {
        index: path.resolve(__dirname, "src/main.ts"),
        stream: path.resolve(__dirname, "src/stream.ts"),
      },
      formats: ["es", "cjs"],
      fileName: (format, name) => `${name}.${format}.js`,
    },
  },
});
