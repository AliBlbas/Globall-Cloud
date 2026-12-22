export type PaymentProvider = 'qicard' | 'fib'
export type ProviderStatus = 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'expired'
export type ProviderPayment = {
  provider: PaymentProvider
  providerRequestId?: string
  providerPaymentId?: string
  providerStatus?: string
  checkoutUrl?: string
  qrCode?: string
  readableCode?: string
  validUntil?: string
  amount?: number
  currency?: string
}

// Provider codes that send a payment to staff review as a refund, and close its checkout link.
// Keep in step with the review list of public.gc_gateway_result
// (supabase/migrations/20261222133059_fib_refund_requested_review.sql).
export const refundReviewCodes = ['REFUNDED','REFUND_REQUESTED','PARTIALLY_REFUNDED','REVERSED','CHARGEBACK']

const jsonHeaders = { Accept: 'application/json', 'Content-Type': 'application/json' }
const timeoutSignal = (ms = 15000) => AbortSignal.timeout(ms)

const envRequired = (name: string) => {
  const value = Deno.env.get(name)?.trim()
  if (!value) throw new Error(`${name} is not configured`)
  return value
}

export const securePaymentUrl = (value: unknown) => {
  if (typeof value !== 'string' || value.length>4096 || !/^https:\/\//i.test(value)) throw new Error('Invalid payment URL')
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid payment URL')
  return url.href
}
const baseUrlRequired = (name: string) => {
  const base = new URL(securePaymentUrl(envRequired(name)))
  if (base.hash || base.search) throw new Error('Invalid payment endpoint')
  return base.href.replace(/\/$/, '')
}

// Installing secrets alone must not start accepting money. The operator opens
// each checkout separately after its integration has been tested.
export const checkoutEnabled = (provider: PaymentProvider) => {
  const name = provider.toUpperCase()
  if (Deno.env.get(name+'_CHECKOUT_ENABLED') !== 'true') return false
  try {
    baseUrlRequired(name+'_API_BASE_URL')
    for(const key of provider==='qicard' ? ['USERNAME','PASSWORD','TERMINAL_ID','WEBHOOK_PUBLIC_KEY'] : ['CLIENT_ID','CLIENT_SECRET']) {
      envRequired(name+'_'+key)
    }
    return true
  } catch { return false }
}

const readJson = async (response: Response):Promise<Record<string,unknown>> => {
  if (!response.ok) throw new Error('Provider unavailable')
  if (response.status === 204) return {}
  const body = await response.json()
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid provider response')
  return body
}

export const paymentIdText = (id: unknown) => {
  if ((typeof id !== 'string' && !(typeof id==='number' && Number.isSafeInteger(id))) ||
      !/^[A-Za-z0-9._:-]{1,180}$/.test(String(id)) || id==='.' || id==='..') throw new Error('Invalid payment reference')
  return String(id)
}
const paymentValue = (value:unknown) => {
  if (value===undefined || value===null) return undefined
  if ((typeof value!=='number' && typeof value!=='string') || !/^\d{1,12}(\.\d{1,6})?$/.test(String(value))) throw new Error('Invalid amount')
  return Number(value)
}
const paymentCurrency = (value:unknown) => {
  if (value===undefined || value===null) return undefined
  if (typeof value!=='string'||!/^[a-z]{3}$/i.test(value.trim())) throw new Error('Invalid currency')
  return value.trim().toUpperCase()
}
const providerCode = (value:unknown) => {
  if (typeof value!=='string'||!/^[a-z0-9_-]{1,80}$/i.test(value.trim())) throw new Error('Invalid status')
  return value.trim().toUpperCase()
}
const verifyReference = (body:Record<string, unknown>, id:string) => {
  for(const field of ['paymentId','id']) {
    if(body[field]!==undefined && paymentIdText(body[field])!==id) throw new Error('Wrong payment reference')
  }
}
const fibAmount = (body:Record<string, unknown>) => {
  const pair=body.monetaryValue ?? body.amount
  const obj = pair && typeof pair==='object' ? pair as Record<string,unknown> : body
  const amount=paymentValue(obj.amount)
  const currency=paymentCurrency(obj.currency??body.currency)
  if ((obj!==body && body.currency!=null && currency!==paymentCurrency(body.currency)) ||
    (body.monetaryValue!=null && body.amount!=null && typeof body.amount!=='object' && paymentValue(body.amount)!==amount))
    throw new Error('Conflicting payment details')
  return {amount,currency}
}

const qicardAuth = () => {
  const username = envRequired('QICARD_USERNAME')
  const password = envRequired('QICARD_PASSWORD')
  return `Basic ${btoa(`${username}:${password}`)}`
}

const qicardHeaders = () => ({
  ...jsonHeaders,
  Authorization: qicardAuth(),
  'X-Terminal-Id': envRequired('QICARD_TERMINAL_ID'),
})

const qicardBase = () => baseUrlRequired('QICARD_API_BASE_URL')

export const qicardCreate = async (input: {
  requestId: string
  amount: number
  currency: string
  finishPaymentUrl: string
  notificationUrl: string
  description?: string
}): Promise<ProviderPayment> => {
  const response = await fetch(`${qicardBase()}/api/v1/payment`, {
    method: 'POST',
    headers: qicardHeaders(),
    signal: timeoutSignal(), redirect: 'error',
    body: JSON.stringify({
      requestId: input.requestId,
      amount: Number(input.amount.toFixed(3)),
      currency: input.currency,
      locale: 'en_US',
      finishPaymentUrl: input.finishPaymentUrl,
      notificationUrl: input.notificationUrl,
      additionalInfo: { globallPaymentSession: input.requestId, description: (input.description || '').slice(0, 120) },
      appChannel: false,
    }),
  })
  const body = await readJson(response)
  return {
    provider: 'qicard',
    providerRequestId: paymentIdText(body.requestId ?? input.requestId),
    providerPaymentId: paymentIdText(body.paymentId),
    providerStatus: providerCode(body.status ?? 'CREATED'),
    checkoutUrl: securePaymentUrl(body.formUrl),
    amount: paymentValue(body.amount),
    currency: paymentCurrency(body.currency),
  }
}

export const qicardStatus = async (paymentId: string): Promise<ProviderPayment> => {
  const response = await fetch(`${qicardBase()}/api/v1/payment/${encodeURIComponent(paymentId)}/status`, {
    method: 'GET',
    headers: qicardHeaders(),
    signal: timeoutSignal(), redirect: 'error',
  })
  const body = await readJson(response)
  verifyReference(body,paymentId)
  return {
    provider: 'qicard',
    providerRequestId: body.requestId==null ? undefined : paymentIdText(body.requestId),
    providerPaymentId: paymentId,
    providerStatus: providerCode(body.status),
    amount: paymentValue(body.amount),
    currency: paymentCurrency(body.currency),
  }
}

export const qicardCancel = async (paymentId: string) => {
  const response = await fetch(`${qicardBase()}/api/v1/payment/${encodeURIComponent(paymentId)}/cancel`, {
    method: 'POST',
    headers: qicardHeaders(),
    signal: timeoutSignal(), redirect: 'error',
  })
  if (!response.ok) throw new Error('Cancellation declined')
}

let fibTokenCache: { token: string; expiresAt: number } | null = null
const fibBase = () => baseUrlRequired('FIB_API_BASE_URL')

const fibAccessToken = async () => {
  if (fibTokenCache && fibTokenCache.expiresAt > Date.now() + 10000) return fibTokenCache.token
  const clientId = envRequired('FIB_CLIENT_ID')
  const clientSecret = envRequired('FIB_CLIENT_SECRET')
  const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret })
  const response = await fetch(`${fibBase()}/auth/realms/fib-online-shop/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form,
    signal: timeoutSignal(), redirect: 'error',
  })
  const body = await readJson(response)
  const token = String(body.access_token || '')
  if (!token) throw new Error('FIB access token was not returned')
  const expiresIn = Math.max(0, Number(body.expires_in ?? 60))
  fibTokenCache = { token, expiresAt: Date.now() + expiresIn * 1000 }
  return token
}

const fibHeaders = async () => ({ ...jsonHeaders, Authorization: `Bearer ${await fibAccessToken()}` })

export const fibCreate = async (input: {
  amount: number
  currency: string
  callbackUrl: string
  description?: string
}): Promise<ProviderPayment> => {
  const response = await fetch(`${fibBase()}/protected/v1/payments`, {
    method: 'POST',
    headers: await fibHeaders(),
    signal: timeoutSignal(), redirect: 'error',
    body: JSON.stringify({
      // FIB reads the amount as a number (MonetaryValue in @first-iraqi-bank/sdk 1.5.0), not as text.
      monetaryValue: { amount: Number(input.amount.toFixed(2)), currency: input.currency },
      statusCallbackUrl: input.callbackUrl,
      description: (input.description || 'Globall Cloud payment').slice(0, 50),
    }),
  })
  const body = await readJson(response)
  return {
    provider: 'fib',
    providerPaymentId: paymentIdText(body.paymentId),
    providerStatus: 'UNPAID',
    checkoutUrl: [body.personalAppLink, body.businessAppLink].find(v => typeof v === 'string' && v.startsWith('https://')) as string | undefined,
    qrCode: typeof body.qrCode === 'string' ? body.qrCode : undefined,
    readableCode: typeof body.readableCode === 'string' ? body.readableCode : undefined,
    validUntil: typeof body.validUntil === 'string' ? body.validUntil : undefined,
    ...fibAmount(body),
  }
}

// FIB reports a payment that was cancelled, or that ran out of time unpaid, as DECLINED and gives
// the reason apart: PAYMENT_CANCELLATION or PAYMENT_EXPIRATION (@first-iraqi-bank/sdk 1.5.0).
// Those two are a cancellation and an expiry, not a failed payment. Any other DECLINED stays DECLINED.
const fibStatusCode = (body:Record<string, unknown>) => {
  const status = providerCode(body.status)
  const reason = typeof body.decliningReason === 'string' ? body.decliningReason.trim().toUpperCase() : ''
  if (status === 'DECLINED' && reason === 'PAYMENT_CANCELLATION') return 'CANCELLED'
  if (status === 'DECLINED' && reason === 'PAYMENT_EXPIRATION') return 'EXPIRED'
  return status
}

export const fibStatus = async (paymentId: string): Promise<ProviderPayment> => {
  const response = await fetch(`${fibBase()}/protected/v1/payments/${encodeURIComponent(paymentId)}/status`, {
    method: 'GET',
    headers: await fibHeaders(),
    signal: timeoutSignal(), redirect: 'error',
  })
  const body = await readJson(response)
  verifyReference(body,paymentId)
  return {
    provider: 'fib',
    providerPaymentId: paymentId,
    providerStatus: fibStatusCode(body),
    ...fibAmount(body),
    validUntil: typeof body.validUntil === 'string' ? body.validUntil : undefined,
  }
}

export const fibCancel = async (paymentId: string) => {
  const response = await fetch(`${fibBase()}/protected/v1/payments/${encodeURIComponent(paymentId)}/cancel`, {
    method: 'POST',
    headers: await fibHeaders(),
    signal: timeoutSignal(), redirect: 'error',
  })
  if (!response.ok && response.status !== 204) await readJson(response)
}

export const createProviderPayment = (provider: PaymentProvider, input: {
  requestId: string
  amount: number
  currency: string
  finishPaymentUrl: string
  notificationUrl: string
  description?: string
}) => provider === 'qicard'
  ? qicardCreate(input)
  : fibCreate({ amount: input.amount, currency: input.currency, callbackUrl: input.notificationUrl, description: input.description })

export const getProviderPayment = (provider: PaymentProvider, paymentId: string) => provider === 'qicard' ? qicardStatus(paymentId) : fibStatus(paymentId)
export const cancelProviderPayment = (provider: PaymentProvider, paymentId: string) => provider === 'qicard' ? qicardCancel(paymentId) : fibCancel(paymentId)

export const normalizeProviderStatus = (provider: PaymentProvider, status: string): ProviderStatus => {
  const normalized = status.trim().toUpperCase()
  if (normalized === 'EXPIRED') return 'expired'
  if (provider === 'qicard') {
    if (normalized === 'SUCCESS') return 'succeeded'
    if (normalized === 'FAILED' || normalized === 'AUTHENTICATION_FAILED') return 'failed'
    if (normalized === 'CANCELLED' || normalized === 'CANCELED') return 'cancelled'
    return 'pending'
  }
  if (normalized === 'PAID') return 'succeeded'
  if (normalized === 'DECLINED') return 'failed'
  if (normalized === 'CANCELLED' || normalized === 'CANCELED') return 'cancelled'
  return 'pending'
}

// The browser and callback supply no settlement fields. All amounts and status
// values reaching SQL come from a fresh authenticated provider lookup.
export const gatewayResult = (session:Record<string,unknown>, checked:ProviderPayment,
  via:'status'|'reconcile'|'webhook'|'cancel',event:string|null=null,signed=false) => {
  const provider=checked.provider, payment=paymentIdText(session.provider_payment_id)
  if (session.provider!==provider || checked.providerPaymentId!==payment ||
      (provider==='qicard' && checked.providerRequestId && checked.providerRequestId!==session.id))
    throw new Error('Payment reference mismatch')
  const code=providerCode(checked.providerStatus)
  if(normalizeProviderStatus(provider,code)==='succeeded' &&
    (checked.amount===undefined || checked.amount!==Number(session.amount) || checked.currency!=='IQD' || session.currency!=='IQD'))
    throw new Error('Payment details mismatch')
  return {p_session:session.id,p_provider:provider,p_payment:payment,p_via:via,p_code:code,
    p_amount:checked.amount??null,p_currency:checked.currency??null,p_event:event,p_signed:signed}
}
