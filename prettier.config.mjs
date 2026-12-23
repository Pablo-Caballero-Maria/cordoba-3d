/**
 * Prettier: formatting for TypeScript, CSS, JSON and Markdown, with Tailwind's classes in their
 * recommended order (prettier-plugin-tailwindcss, from the theme in globals.css).
 */
const config = {
  printWidth: 110,
  plugins: ["prettier-plugin-tailwindcss"],
  tailwindStylesheet: "./src/app/globals.css",
};

export default config;
