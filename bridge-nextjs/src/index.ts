'use client';
/**
 * @nebulr-group/bridge-nextjs
 *
 * The Bridge for Next.js, in the browser: bridge-react 1.0 (the same components, hooks, stores and names), with
 * `<BridgeBootstrap>` wired to the App Router. The server side is `@nebulr-group/bridge-nextjs/server`; the default look
 * is `@nebulr-group/bridge-nextjs/styles`.
 *
 * This module is a client boundary ("use client"): a server component (the root layout, a page) renders its components,
 * and everything else in it (the hooks, the stores, `bridgeFetch`, `logout`) is for client components. Next.js does
 * not take `export *` in a client boundary, so every name is listed; a test keeps the list equal to bridge-react's.
 */
export { BridgeBootstrap, type BridgeBootstrapProps } from './client/BridgeBootstrap.js';

// Everything else is bridge-react's, under the same names.
export {
  bridgeClient, bridgeConfig, getBridge, getConfig, AUTH_PAGES, BILLING_PAGES, decide, findRule, flagsAllow, billing,
  flags, flagsStatus, liveStatus, me, plans, resource, session, signedIn, usage, user, workspace, workspaces,
  entitlements, billingGate, billingLocked, useBridge, useFlag, useMe, useQuota, useSession, useSignedIn, useStore,
  useUser, useWorkspace, useWorkspaces, canManageBilling, canManageTeam, flag, flagReason, requireFlag, logout,
  bridgeFetch, closeUpgrade, onBridgeQuotaExceeded, openUpgrade, parseQuotaRefusal, readPaymentRequired,
  upgradeRequest, cancelRecheck, confirmItIsYou, recheckRequest, withRecheck, carryEmail, takeCarriedEmail,
  handoffSignIn, readHandoff, returnToProgram, errorMessage, setUserLocale, translator, PROFILE_LANGUAGES,
  providerName, BridgeError, codeRefusal, emailConfirmationOf, isBridgeError, isPasswordExpired, managedByProvider,
  needsRecheck, STANDARD_FLAGS, USER_LANGUAGES, encodeQr, qrPath, BridgeAuthRoutes, SignInForm, SignUpForm,
  VerifyEmail, RecheckDialog, MagicLinkLanding, PasskeySetupLanding, PasskeyOffer, PasskeyManager, SecuritySettings,
  ChangePassword, EmailCodeScreen, CheckYourEmail, CodeInput, QrCode, RecoveryCodes, ConnectedTools, DeviceApproval,
  DeviceSignIn, Approvals, approvalRows, withAnswer, DeleteAccount, toolRows, ForgotPassword, SetPassword,
  InviteLanding, WorkspaceChooser, SocialButtons, SecondStepForm, HandoffSignIn, HostedSignIn, HostedCallback,
  SignOutButton, ProfileName, ProfileMenu, MyProfile, EmailSettings, ProfileSecuritySettings, EmailChangeLanding,
  FeatureFlag, UpgradeDialog, BridgeUpgradeDialog, LiveStatusBadge, TeamPanel, MemberList, InviteList, InviteDialog,
  EditMemberDialog, ConfirmDialog, WorkspaceForm, TermsNotice, PhoneInput, PasswordStrength, ProfileForm,
  ActivityList, activitySearch, activityWhen, personWord, roleWord, whatOf, whoOf, BridgeBillingRoutes, PlanPicker,
  BillingPortalButton, SubscriptionStatus, CurrentPlan, CurrentUsage, NextInvoice, BillingNotice,
  BridgeBillingNotice, QuotaBanner, BridgeQuotaBanner, QuotaGate, Entitled, CheckoutNotice, AddCardButton,
  BillingDetails, Invoices, Addons, addons, InvoicePrint,
} from '@nebulr-group/bridge-react';

export type {
  BridgeConfig, BridgeMessages, FlagRequirement, ResolvedConfig, RouteRule, AuthPage, BillingPage, GuardDecision,
  GuardInput, BridgeLocation, BridgeNavigate, Resource, ResourceStore, Readable, EntitlementsState, Quota,
  QuotaHandle, QuotaLevel, QuotaState, LogoutOptions, LogoutResult, BridgeQuotaRefusal, UpgradeDialogProps,
  UpgradeRequest, RecheckRequest, HandoffState, MenuHref, BridgeMessageKey, BridgeTranslator, PluginMessageKey,
  QrMatrix, QrLevel, BillingGateState, Bridge, BridgeErrorKind, EmailCodeStep, Me, MyLogin, PendingEmailChange,
  ProfileField, QuotaSnapshot, RecheckMethod, SecondStepMethod, SecurityStatus, SessionState, SessionUser,
  SessionWorkspace, UserLanguage, ApprovalRow, ApprovalStatus, ListedApproval, ListedSession, ToolRow,
  FeatureFlagOffInfo, WordsEvent, WordsLookup, Addon, WorkspaceAddon, Invoice, InvoiceLine, InvoiceStatus, PaysBy,
} from '@nebulr-group/bridge-react';
