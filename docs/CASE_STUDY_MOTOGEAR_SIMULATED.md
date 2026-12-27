# Pre-Spend Media Plan: MotoGear (Simulated ₹30,000/mo Test)

> **Transparency Note:** MotoGear is a fictional D2C bike and car accessories storefront I built as a local HTML/CSS/JS prototype. No real ad money was spent here. This document shows how I would structure a ₹30,000/month test budget, set break-even guardrails, and review week-1 data before scaling.

## 1. Unit Economics First (Before Touching Ads Manager)

Using `src/metrics.js` (`econ` command) on a ₹1,499 flagship helmet mount kit:

| Line Item | Value | Notes |
|---|---:|---|
| Selling Price (AOV) | ₹1,499 | Assumed 12% GST-inclusive |
| Net Revenue (ex-GST) | ₹1,338.39 | `1499 / 1.12` |
| COGS | ₹520 | Product landed cost |
| Shipping | ₹90 | Forward courier average |
| Payment Gateway (2%) | ₹29.98 | UPI / Card blended |
| RTO / Return Allowance (8%) | ₹119.92 | Buffer for COD refusals in India |
| **Contribution Margin** | **₹578.49 (43.2%)** | Before ad spend |
| **Break-Even ROAS** | **2.59x** | Minimum ROAS on total order value |
| **Max (Break-Even) CPA** | **₹578.49** | Maximum CPA before losing money |
| **Target CPA (₹150 profit/order)** | **₹428.49** | Rounded to **₹420** as campaign guardrail |

## 2. Simulated ₹30,000/mo Budget Split

- **Top of Funnel (60% / ₹18,000):** Broad + Rider Interest ad sets testing 3 creative hooks (UGC install demo, vibration-test POV, problem-solution static).
- **Middle of Funnel (20% / ₹6,000):** Product carousel for 30-day video viewers and Instagram engagers.
- **Bottom of Funnel (20% / ₹6,000):** Dynamic retargeting for 7-day cart abandoners with clear COD + UPI checkout reassurance.

## 3. Creative Testing Matrix (3 Angles)

1. **Hook 1 (Pain Point):** *"Phone mount shaking loose at 70 km/h?"* → 15s POV road-vibration clip.
2. **Hook 2 (Speed/Ease):** *"30-second tool-free handlebar install"* → Time-lapse unboxing + lock test.
3. **Hook 3 (Offer/Trust):** Static comparison card showing metal clamp vs cheap plastic mounts + ₹1,499 price anchor.

## 4. Week-1 Simulated Diagnostic Walkthrough

Running `node bin/cli.js analyze samples/meta-d2c-simulated.csv --target-cpa 420` on the simulated 7-day snapshot flags:
- **Scale candidate:** `MG_TOF_Broad_HelmetMount_UGC` (₹353.85 CPA on 26 conversions — under the ₹420 guardrail).
- **Hold rule:** `MG_TOF_Test_Gloves_Hook2` (30 hours active — do not edit before 48 hours).
- **Creative refresh:** `MG_MOF_ProductDemo_Carousel` (Frequency 3.4, CTR 0.80% — swap carousel cover).
- **Landing page check:** `MG_LP_Test_PhoneMount_Static` (1.50% CTR, 60.3% LPV rate, 0.63% CVR — clicks are coming in, but mobile load speed and product-page trust need fixing).
