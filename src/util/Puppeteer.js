const FRAME_CLOSED_ERROR = /Target closed|Session closed/i;
const BINDING_TIMEOUT_MS = 5000;
const BINDING_POLLING_MS = 100;

/**
 * Expose a function to the page if it does not exist
 *
 * NOTE:
 * Rewrite it to 'upsertFunction' after updating Puppeteer to 20.6 or higher
 * using page.removeExposedFunction
 * https://pptr.dev/api/puppeteer.page.removeexposedfunction
 *
 * @param {object} page - Puppeteer Page instance
 * @param {string} name
 * @param {Function} fn
 */
async function exposeFunctionIfAbsent(page, name, fn) {
    const exist = await page.evaluate((name) => {
        return typeof window[name] === 'function';
    }, name);
    if (exist) {
        return;
    }
    try {
        await page.exposeFunction(name, fn);
    } catch (error) {
        const message = error?.message || String(error);
        const isAlreadyExists =
            message.includes(`binding with name ${name}`) &&
            message.includes('already exists');
        const isFrameClosed = FRAME_CLOSED_ERROR.test(message);

        if (!isAlreadyExists && !isFrameClosed) {
            throw error;
        }

        // Puppeteer keeps the binding registered after an iframe closes
        // mid-expose or during a concurrent expose race. Wait briefly to
        // confirm the main frame actually received the callable binding.
        try {
            await page.waitForFunction(
                (name) => typeof window[name] === 'function',
                { polling: BINDING_POLLING_MS, timeout: BINDING_TIMEOUT_MS },
                name,
            );
        } catch {
            throw error;
        }
    }
}

module.exports = { exposeFunctionIfAbsent };
