/**
 * Where the suite finds the shop: two addresses from the environment, both on this computer. The specs place orders, make products and
 * change stock, so anything that is not this computer is refused before a browser opens.
 */
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

export const isLocalHost = (hostname: string) => LOCAL_HOSTS.includes(hostname);

/** The address in the environment variable `name`, without a trailing slash. Throws unless it is on this computer. */
export function localAddress(name: string): string {
  const value = process.env[name]?.trim();
  if (!value)
    throw new Error(
      `Set ${name} to an address on this computer, or let "npm run test:browser:shop -- --api <API folder>" start everything (see CONTRIBUTING.md).`,
    );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not an address: ${value}`);
  }
  if (!/^https?:$/.test(url.protocol) || !isLocalHost(url.hostname))
    throw new Error(`${name} must be on this computer (localhost or 127.0.0.1), not ${url.host}: these tests place orders.`);
  return url.origin;
}

/** The website built as production builds it. */
export const webAddress = () => localAddress("BROWSER_TEST_WEB");
/** The API that website was built for. */
export const apiAddress = () => localAddress("BROWSER_TEST_API");
/** The website built with staging's flags, for the smaller smoke set; null leaves that set out. */
export const stagingWebAddress = () => (process.env.BROWSER_TEST_WEB_STAGING ? localAddress("BROWSER_TEST_WEB_STAGING") : null);
