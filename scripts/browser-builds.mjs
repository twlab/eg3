// CI builds one edition per runner. Local and release checks still use both.
export function browserBuilds(args = process.argv.slice(2)) {
  if (!args.length) return ["dist", "dist-basic"];
  if (args.length === 1 && args[0] === "--full") return ["dist"];
  if (args.length === 1 && args[0] === "--basic") return ["dist-basic"];
  throw new Error("Expected --full, --basic or no edition flag to test both builds");
}
