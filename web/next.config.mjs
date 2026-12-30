// A fully static site: `next build` writes plain files to out/. There is no server code, no API route and no database.
const nextConfig = {
  output: 'export',
  images: { unoptimized: true },
  reactStrictMode: false,          // the game engine is started once; strict mode would start it twice in development
};
export default nextConfig;
