import assert from 'node:assert/strict';
import test from 'node:test';
import { createVouchaReactComponent } from '../integrations/react-core.mjs';
import { createVouchaVueComponent } from '../integrations/vue-core.mjs';

function createFakeWidgetElement() {
  const listeners = new Map();
  let resetCalls = 0;
  let executeCalls = 0;
  let token = '';

  return {
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type, fn) {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
    dispatch(type, detail) {
      const fn = listeners.get(type);
      if (fn) fn({ detail });
    },
    listenerCount() {
      return listeners.size;
    },
    reset() {
      resetCalls += 1;
      token = '';
    },
    execute() {
      executeCalls += 1;
    },
    getResponse() {
      return token;
    },
    isVerified() {
      return Boolean(token);
    },
    _setToken(t) {
      token = t;
    },
    _counts() {
      return { resetCalls, executeCalls };
    },
  };
}

test('React wrapper renders <voucha-widget>, wires events, cleans up, and exposes imperative ref', () => {
  const fakeEl = createFakeWidgetElement();
  let effectCleanup = null;
  let refApi = null;
  const refs = [];

  const mockReact = {
    forwardRef(renderFn) {
      return renderFn;
    },
    useRef(init) {
      const box = { current: init };
      refs.push(box);
      return box;
    },
    useEffect(fn) {
      if (refs[0]) refs[0].current = fakeEl;
      effectCleanup = fn();
    },
    useImperativeHandle(_ref, factory) {
      refApi = factory();
    },
    createElement(tag, props) {
      return { tag, props };
    },
  };

  const VouchaCaptcha = createVouchaReactComponent(mockReact);
  const received = { verified: null, stepup: null, error: null, expired: 0, reset: 0 };

  const vnode = VouchaCaptcha(
    {
      sitekey: 'vk_react_test',
      endpoint: 'https://captcha.example/api/v1',
      theme: 'dark',
      lang: 'en',
      demoRisk: 'stepup',
      className: 'my-captcha',
      onVerify: (tok, detail) => {
        received.verified = { tok, detail };
      },
      onStepUp: (detail) => {
        received.stepup = detail;
      },
      onError: (detail) => {
        received.error = detail;
      },
      onExpire: () => {
        received.expired += 1;
      },
      onReset: () => {
        received.reset += 1;
      },
    },
    { current: null }
  );

  assert.equal(vnode.tag, 'voucha-widget');
  assert.equal(vnode.props.sitekey, 'vk_react_test');
  assert.equal(vnode.props['demo-risk'], 'stepup');
  assert.equal(vnode.props.class, 'my-captcha');
  assert.equal(fakeEl.listenerCount(), 5);

  fakeEl._setToken('vt_v1.demo.sig');
  fakeEl.dispatch('voucha:verified', { token: 'vt_v1.demo.sig', mode: 'pow-checkbox' });
  fakeEl.dispatch('voucha:stepup', { riskScore: 55 });
  fakeEl.dispatch('voucha:error', { error: 'TEST_ERR' });
  fakeEl.dispatch('voucha:expired');
  fakeEl.dispatch('voucha:reset');

  assert.equal(received.verified.tok, 'vt_v1.demo.sig');
  assert.equal(received.stepup.riskScore, 55);
  assert.equal(received.error.error, 'TEST_ERR');
  assert.equal(received.expired, 1);
  assert.equal(received.reset, 1);

  assert.equal(refApi.getResponse(), 'vt_v1.demo.sig');
  assert.equal(refApi.isVerified(), true);
  refApi.execute();
  refApi.reset();
  assert.deepEqual(fakeEl._counts(), { resetCalls: 1, executeCalls: 1 });
  assert.equal(refApi.isVerified(), false);

  effectCleanup();
  assert.equal(fakeEl.listenerCount(), 0);
});

test('Vue 3 wrapper supports v-model updates, emits events, cleans up, and exposes methods', () => {
  const fakeEl = createFakeWidgetElement();
  let mountCb = null;
  let unmountCb = null;
  let exposed = null;
  const emitted = [];

  const mockVue = {
    defineComponent(def) {
      return def;
    },
    ref(init) {
      return { value: init };
    },
    onMounted(fn) {
      mountCb = fn;
    },
    onBeforeUnmount(fn) {
      unmountCb = fn;
    },
    h(tag, props) {
      return { tag, props };
    },
  };

  const Comp = createVouchaVueComponent(mockVue);
  assert.equal(Comp.name, 'VouchaCaptcha');

  const render = Comp.setup(
    {
      sitekey: 'vk_vue_test',
      endpoint: '/api/v1',
      theme: 'light',
      lang: 'en',
      name: 'voucha-token',
      demoRisk: 'low',
    },
    {
      emit: (name, ...args) => emitted.push([name, ...args]),
      expose: (obj) => {
        exposed = obj;
      },
    }
  );

  const vnode = render();
  assert.equal(vnode.tag, 'voucha-widget');
  assert.equal(vnode.props.sitekey, 'vk_vue_test');
  assert.equal(vnode.props['demo-risk'], 'low');

  vnode.props.ref.value = fakeEl;
  mountCb();
  assert.equal(fakeEl.listenerCount(), 5);

  fakeEl._setToken('vt_v1.vue.sig');
  fakeEl.dispatch('voucha:verified', { token: 'vt_v1.vue.sig', mode: 'hybrid-stepup' });
  fakeEl.dispatch('voucha:expired');

  assert.deepEqual(emitted[0], ['update:modelValue', 'vt_v1.vue.sig']);
  assert.equal(emitted[1][0], 'verify');
  assert.equal(emitted[1][1], 'vt_v1.vue.sig');
  assert.deepEqual(emitted[2], ['update:modelValue', '']);
  assert.deepEqual(emitted[3], ['expire']);

  assert.equal(exposed.isVerified(), true);
  exposed.execute();
  exposed.reset();
  assert.deepEqual(fakeEl._counts(), { resetCalls: 1, executeCalls: 1 });

  unmountCb();
  assert.equal(fakeEl.listenerCount(), 0);
});
