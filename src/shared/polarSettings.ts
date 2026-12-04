import type { PolarConfig } from '../background/polarClient';

declare const __PUBLISHER__: { polar: PolarConfig | null; portal: string; checkout: string; privacyPolicy: string };
const publisher = typeof __PUBLISHER__ === 'undefined' ? { polar: null, portal: '', checkout: '', privacyPolicy: '' } : __PUBLISHER__;
export const polarConfig = publisher.polar;
export const polarPortal = publisher.portal;
export const polarCheckout = publisher.checkout;
export const privacyPolicyUrl = publisher.privacyPolicy;
export const licenseScope = polarConfig ? [polarConfig.origin, polarConfig.organizationId, polarConfig.benefitId].join('|') : '';
