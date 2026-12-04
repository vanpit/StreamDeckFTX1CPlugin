import typescript from "@rollup/plugin-typescript";
import resolve from "@rollup/plugin-node-resolve";
import commonjs from "@rollup/plugin-commonjs";

export default {
  input: "src/plugin.ts",
  output: {
    file: "pl.sq8msx.ftx1control.sdPlugin/bin/plugin.js",
    format: "cjs",
    sourcemap: true
  },
  external: [],
  plugins: [resolve({ preferBuiltins: true }), commonjs(), typescript({ tsconfig: "./tsconfig.json", noEmitOnError: true })]
};
