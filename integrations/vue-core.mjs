let widgetLoadStarted = false;

function ensureWidgetLoaded() {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') return;
  if (customElements.get('voucha-widget') || widgetLoadStarted) return;
  widgetLoadStarted = true;
  import('../widget/voucha-widget.js').catch(() => {
    widgetLoadStarted = false;
  });
}

export function createVouchaVueComponent(Vue) {
  const { defineComponent, ref, onMounted, onBeforeUnmount, h } = Vue;

  return defineComponent({
    name: 'VouchaCaptcha',
    props: {
      sitekey: { type: String, default: 'vk_demo_public' },
      endpoint: { type: String, default: '/api/v1' },
      theme: { type: String, default: 'auto' },
      lang: { type: String, default: 'en' },
      name: { type: String, default: 'voucha-token' },
      demoRisk: { type: String, default: undefined },
      modelValue: { type: String, default: '' },
    },
    emits: ['update:modelValue', 'verify', 'stepup', 'error', 'expire', 'reset'],
    setup(props, { emit, expose }) {
      const elRef = ref(null);

      const onVerified = (ev) => {
        const detail = ev?.detail || {};
        const token = detail.token || '';
        emit('update:modelValue', token);
        emit('verify', token, detail);
      };
      const onStepUp = (ev) => emit('stepup', ev?.detail || {});
      const onError = (ev) => emit('error', ev?.detail || {});
      const onExpired = () => {
        emit('update:modelValue', '');
        emit('expire');
      };
      const onReset = () => {
        emit('update:modelValue', '');
        emit('reset');
      };

      onMounted(() => {
        ensureWidgetLoaded();
        const el = elRef.current ?? elRef.value;
        if (!el || typeof el.addEventListener !== 'function') return;
        el.addEventListener('voucha:verified', onVerified);
        el.addEventListener('voucha:stepup', onStepUp);
        el.addEventListener('voucha:error', onError);
        el.addEventListener('voucha:expired', onExpired);
        el.addEventListener('voucha:reset', onReset);
      });

      onBeforeUnmount(() => {
        const el = elRef.current ?? elRef.value;
        if (!el || typeof el.removeEventListener !== 'function') return;
        el.removeEventListener('voucha:verified', onVerified);
        el.removeEventListener('voucha:stepup', onStepUp);
        el.removeEventListener('voucha:error', onError);
        el.removeEventListener('voucha:expired', onExpired);
        el.removeEventListener('voucha:reset', onReset);
      });

      const getEl = () => elRef.value ?? elRef.current;

      expose({
        reset() {
          getEl()?.reset?.();
        },
        execute() {
          getEl()?.execute?.();
        },
        getResponse() {
          return getEl()?.getResponse?.() ?? '';
        },
        isVerified() {
          return Boolean(getEl()?.isVerified?.());
        },
      });

      return () => {
        const attrs = {
          ref: elRef,
          sitekey: props.sitekey,
          endpoint: props.endpoint,
          theme: props.theme,
          lang: props.lang,
          name: props.name,
        };
        if (props.demoRisk !== undefined) {
          attrs['demo-risk'] = props.demoRisk;
        }
        return h('voucha-widget', attrs);
      };
    },
  });
}
