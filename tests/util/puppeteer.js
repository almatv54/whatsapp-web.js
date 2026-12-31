const { expect } = require('chai');
const sinon = require('sinon');

const { exposeFunctionIfAbsent } = require('../../src/util/Puppeteer');

function createPage({ error, bound = true } = {}) {
    const registered = new Set();
    const mainFrame = new Set();
    return {
        mainFrame,
        evaluate: sinon.spy(async (_fn, name) => mainFrame.has(name)),
        exposeFunction: sinon.spy(async (name) => {
            if (registered.has(name)) {
                throw new Error(
                    `Failed to add page binding with name ${name}: window['${name}'] already exists!`,
                );
            }
            registered.add(name);
            if (bound) mainFrame.add(name);
            if (error) throw error;
        }),
        waitForFunction: sinon.spy(async (predicate, _options, name) => {
            const window = Object.fromEntries(
                [...mainFrame].map((key) => [key, () => {}]),
            );
            sinon.define(globalThis, 'window', window);
            try {
                if (!predicate(name)) throw new Error('Waiting failed');
            } finally {
                sinon.restore();
            }
        }),
    };
}

const rejection = (promise) =>
    promise.then(
        () => undefined,
        (error) => error,
    );

describe('exposeFunctionIfAbsent', function () {
    const name = 'onQRChangedEvent';
    const fn = () => {};

    it('exposes a missing function', async function () {
        const page = createPage();
        await exposeFunctionIfAbsent(page, name, fn);
        expect(page.exposeFunction.calledOnceWithExactly(name, fn)).to.equal(
            true,
        );
        expect(page.waitForFunction.called).to.equal(false);
    });

    it('does nothing when the function already exists', async function () {
        const page = createPage();
        page.mainFrame.add(name);
        await exposeFunctionIfAbsent(page, name, fn);
        expect(page.exposeFunction.called).to.equal(false);
    });

    it('succeeds when an iframe closes mid-expose but main frame got the binding', async function () {
        for (const message of [
            'Protocol error (Runtime.addBinding): Target closed',
            'Protocol error (Runtime.addBinding): Session closed',
        ]) {
            const page = createPage({ error: new Error(message), bound: true });
            await exposeFunctionIfAbsent(page, name, fn);
            expect(page.waitForFunction.calledOnce).to.equal(true);
        }
    });

    it('succeeds when binding already exists and becomes callable in main frame', async function () {
        const page = createPage({
            error: new Error(
                `Failed to add page binding with name ${name}: window['${name}'] already exists!`,
            ),
            bound: true,
        });
        await exposeFunctionIfAbsent(page, name, fn);
        expect(page.waitForFunction.calledOnce).to.equal(true);
    });

    it('rethrows original error if binding never appears in main frame', async function () {
        const original = new Error(
            'Protocol error (Runtime.addBinding): Target closed',
        );
        const page = createPage({ error: original, bound: false });
        const err = await rejection(exposeFunctionIfAbsent(page, name, fn));
        expect(err).to.equal(original);
    });

    it('rethrows unrelated errors immediately', async function () {
        const original = new Error('Unexpected CDP failure');
        const page = createPage({ error: original, bound: true });
        const err = await rejection(exposeFunctionIfAbsent(page, name, fn));
        expect(err).to.equal(original);
        expect(page.waitForFunction.called).to.equal(false);
    });
});
