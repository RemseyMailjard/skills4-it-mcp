// Gebouwde widgets worden als tekst meegebundeld (zie "rules" in wrangler.jsonc).
declare module '*.html' {
  const html: string;
  export default html;
}
