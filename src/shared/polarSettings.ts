import type { PolarConfig } from '../background/polarClient';

declare const __PUBLISHER__: { polar: PolarConfig | null; checkout: string; privacyPolicy: string };
const publisher = typeof __PUBLISHER__ === 'undefined' ? { polar: null, checkout: '', privacyPolicy: '' } : __PUBLISHER__;
export const polarConfig = publisher.polar;
export const polarCheckout = publisher.checkout;
export const privacyPolicyUrl = publisher.privacyPolicy;
export const licenseScope = polarConfig ? [polarConfig.origin, polarConfig.organizationId, polarConfig.benefitId].join('|') : '';
