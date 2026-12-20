const path = require("path");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const CopyPlugin = require("copy-webpack-plugin");
const { Compilation, WebpackError, sources } = require("webpack");

// Length of the content hash in production filenames: the first 8 hex
// characters of the SHA-256 of the final file (the scheme hashup used).
const HASH_LENGTH = 8;

/**
 * Writes `assets/manifest.json`, which maps the unhashed CSS/JS paths to the
 * hashed ones, e.g. "assets/css/main.css" → "assets/css/main.25fec2f8.css".
 * The kirby-hashed-assets plugin reads this file to resolve `css()`/`js()`
 * calls in templates to the hashed filenames.
 *
 * Fails the build if a required entry is missing (e.g. after a change to the
 * filename pattern) or if two hashed files would map to the same key.
 */
class HashedAssetsManifestPlugin {
  constructor({ hashLength, required }) {
    this.pattern = new RegExp(
      `^((?:css|js)/.+)\\.[0-9a-f]{${hashLength}}\\.(css|js)$`,
    );
    this.required = required;
  }

  apply(compiler) {
    compiler.hooks.thisCompilation.tap(
      "HashedAssetsManifestPlugin",
      (compilation) => {
        compilation.hooks.processAssets.tap(
          {
            name: "HashedAssetsManifestPlugin",
            // Run after RealContentHashPlugin has written the final hashes.
            stage: Compilation.PROCESS_ASSETS_STAGE_REPORT,
          },
          () => {
            const manifest = {};
            const fail = (message) =>
              compilation.errors.push(
                new WebpackError(`HashedAssetsManifestPlugin: ${message}`),
              );

            for (const { name } of compilation.getAssets()) {
              const match = name.match(this.pattern);
              if (!match) continue;
              const key = `assets/${match[1]}.${match[2]}`;
              if (manifest[key]) {
                fail(`${key} maps to both ${manifest[key]} and assets/${name}`);
              }
              manifest[key] = `assets/${name}`;
            }

            for (const key of this.required) {
              if (!manifest[key]) fail(`no hashed file found for ${key}`);
            }

            const sorted = Object.fromEntries(Object.entries(manifest).sort());
            compilation.emitAsset(
              "manifest.json",
              new sources.RawSource(JSON.stringify(sorted, null, 2)),
            );
          },
        );
      },
    );
  }
}

module.exports = (env, argv) => {
  // Production builds get content hashes in the CSS/JS filenames for cache
  // busting, plus a manifest.json. Development builds keep the plain
  // filenames, which kirby-hashed-assets uses directly when they exist.
  // Without --mode, webpack defaults to production, so treat that the same.
  const isProduction = argv.mode !== "development";
  // Note: src/css/main.css excludes this file from Tailwind's source scan,
  // because "[contenthash:…]" would otherwise become an arbitrary CSS class.
  const hash = isProduction ? `.[contenthash:${HASH_LENGTH}]` : "";

  return {
    entry: ["./src/js/main.js", "./src/js/maincss.js"],
    // All build output goes below `/assets`. Every asset name below is relative
    // to this folder, so nothing is written outside `output.path` (which
    // webpack 6 will treat as an error).
    output: {
      path: path.resolve(__dirname, "assets"),
      filename: `js/main${hash}.js`,
      // Content hash = SHA-256 of the final file content, as hex (see
      // optimization.realContentHash and HASH_LENGTH).
      hashFunction: "sha256",
      hashDigest: "hex",
    },
    optimization: {
      realContentHash: true,
    },
    plugins: [
      new MiniCssExtractPlugin({
        filename: `css/[name]${hash}.css`,
      }),
      new CopyPlugin({
        patterns: [
          // Copy all files in the `/src/images` directory to the `/assets/images`
          // directory – even if they are not referenced in a JS or CSS file
          { from: "src/images", to: "images" },

          // Copy all files in the `/src/fonts` directory to the `/assets/fonts`
          // directory – even if they are not referenced in a JS or CSS file
          { from: "src/fonts", to: "fonts" },
        ],
      }),
      ...(isProduction
        ? [
            new HashedAssetsManifestPlugin({
              hashLength: HASH_LENGTH,
              required: ["assets/css/main.css", "assets/js/main.js"],
            }),
          ]
        : []),
    ],
    module: {
      rules: [
        {
          // Process JS files
          test: /\.(?:js|mjs|cjs)$/,
          exclude: /node_modules/,
          use: {
            loader: "babel-loader",
            options: {
              presets: [
                [
                  "@babel/preset-env",
                  {
                    modules: false,
                  },
                ],
              ],
            },
          },
        },
        {
          // Process CSS files
          test: /\.css$/i,
          use: [
            {
              loader: MiniCssExtractPlugin.loader,
            },
            {
              loader: "css-loader",
              options: {
                importLoaders: 1,
                sourceMap: true,
              },
            },
            {
              loader: "postcss-loader",
            },
          ],
        },
        {
          // Copy all font files in use to the `/assets/fonts` directory.
          // The original font files must be stored in the `/src/fonts` directory.
          // This is required because SVG files may be used for webfonts as well
          // as for images. That’s why only SVG files in the `/src/fonts`
          // directory should be processed by this rule. SVG files in the
          // `/src/images` directory are processed by the “copy-webpack-plugin”.
          test: /\.(woff(2)?|ttf|eot|svg)(\?v=\d+\.\d+\.\d+)?$/,
          include: path.resolve(__dirname, "src/fonts"),
          type: "asset/resource",
          generator: {
            filename: "fonts/[name][ext][query]",
          },
        },
        {
          // Copy all image files, which are in use and which are stored in
          //`/src/images` to the `/assets/images` directory. This prevents
          // duplicates because the default behavior of webpack is storing a
          // renamed version of the image in the `/assets` directory. But since
          // images from `/src/images` are already copied to `/assets/images` by
          // the “copy-webpack-plugin”, we would have the same image twice within
          // the `/assets` directory.
          test: /\.(jp(e)?g|png|gif|webp|svg)(\?v=\d+\.\d+\.\d+)?$/,
          include: path.resolve(__dirname, "src/images"),
          type: "asset/resource",
          generator: {
            filename: "images/[name][ext][query]",
          },
        },
      ],
    },
  };
};
