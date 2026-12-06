let widgetLoadStarted = false;

function ensureWidgetLoaded() {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') return;
  if (customElements.get('voucha-widget') || widgetLoadStarted) return;
  widgetLoadStarted = true;
  import('../widget/voucha-widget.js').catch(() => {
    widgetLoadStarted = false;
  });
}

export function createVouchaReactComponent(React) {
  const { forwardRef, useEffect, useImperativeHandle, useRef, createElement } = React;

  const VouchaCaptcha = forwardRef(function VouchaCaptcha(props, ref) {
    const {
      sitekey = 'vk_demo_public',
      endpoint = '/api/v1',
      theme = 'auto',
      lang = 'en',
      name = 'voucha-token',
      demoRisk,
      className,
      style,
      onVerify,
      onStepUp,
      onError,
      onExpire,
      onReset,
    } = props || {};

    const elRef = useRef(null);
    const handlersRef = useRef({ onVerify, onStepUp, onError, onExpire, onReset });
    handlersRef.current = { onVerify, onStepUp, onError, onExpire, onReset };

    useEffect(() => {
      ensureWidgetLoaded();
      const el = elRef.current;
      if (!el || typeof el.addEventListener !== 'function') return undefined;

      const handleVerified = (ev) => {
        const detail = ev?.detail || {};
        handlersRef.current.onVerify?.(detail.token || '', detail);
      };
      const handleStepUp = (ev) => handlersRef.current.onStepUp?.(ev?.detail || {});
      const handleError = (ev) => handlersRef.current.onError?.(ev?.detail || {});
      const handleExpired = () => handlersRef.current.onExpire?.();
      const handleReset = () => handlersRef.current.onReset?.();

      el.addEventListener('voucha:verified', handleVerified);
      el.addEventListener('voucha:stepup', handleStepUp);
      el.addEventListener('voucha:error', handleError);
      el.addEventListener('voucha:expired', handleExpired);
      el.addEventListener('voucha:reset', handleReset);

      return () => {
        el.removeEventListener('voucha:verified', handleVerified);
        el.removeEventListener('voucha:stepup', handleStepUp);
        el.removeEventListener('voucha:error', handleError);
        el.removeEventListener('voucha:expired', handleExpired);
        el.removeEventListener('voucha:reset', handleReset);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        reset() {
          elRef.current?.reset?.();
        },
        execute() {
          elRef.current?.execute?.();
        },
        getResponse() {
          return elRef.current?.getResponse?.() ?? '';
        },
        isVerified() {
          return Boolean(elRef.current?.isVerified?.());
        },
      }),
      []
    );

    const attrs = {
      ref: elRef,
      sitekey,
      endpoint,
      theme,
      lang,
      name,
      style,
    };
    if (demoRisk !== undefined) attrs['demo-risk'] = demoRisk;
    if (className !== undefined) attrs.class = className;

    return createElement('voucha-widget', attrs);
  });

  VouchaCaptcha.displayName = 'VouchaCaptcha';
  return VouchaCaptcha;
}
