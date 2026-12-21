# Cookies

- **id:** `cookies` · **path:** `/cookies/`
- **tab:** Cookies · **about:** what is stored in your browser
- **updated:** 26 November 2026

**In short.** Necessary cookies and local storage keep you signed in, recognise your device and remember your settings, including your cookie choice; they are always on. There are two optional categories. “Analytics”: the Plerdy service shows us how visitors use our pages (clicks, scrolling, session recordings), and Google Analytics gives us visit statistics. “Advertising”: Google Ads measures which of our ads brought visitors and shows our ads to people who have already visited. Both are switched on only if you press “Accept” in the cookie banner or turn them on in “Cookie settings”. The site itself shows no ads from others. When live streams open, one more optional item will be added: video from Facebook, loaded only with your consent. With “Advertising” on, the Meta Pixel also measures our ads on Facebook and Instagram.

## What is stored {#today}

These are necessary for the site to work and are always on:

| Name | Type | Why | How long |
|---|---|---|---|
| __Secure-t2f.session_token | cookie | keeps you signed in | 60 days, renewed while you use the site |
| __Host-t2f_device | cookie | a random device identifier: keeps your guest data, a Pass bought on this device and device bans; set when you first do something that needs saving, for example sign in or buy the Pass | 400 days |
| sign-in cookie | cookie | used only during “Continue with Google”, to protect against forged requests | short-lived |
| t2f_map_hint | cookie | remembers that you have seen the map hint | 1 year |
| t2f:lang | local storage | so the site opens in the language you chose and doesn’t suggest it again | until you clear the site data |
| t2f: keys | local and session storage | your settings, your cookie choice, schedule, notifications and similar site data; session storage is cleared when you close the tab | until you clear the site data |

These entries are not used for tracking or advertising. Local storage stays on your device unless a feature sends it to our server, for example your schedule when you are signed in.

## Cookie banner and your choice {#banner}

On your first visit the cookie banner shows what we store and offers “Accept”, “Necessary only” and “Customize”. “Accept” turns on both optional categories: “Analytics” (Plerdy and Google Analytics) and “Advertising” (Google Ads); “Necessary only” and closing the banner with × keep both off. In “Customize” you can turn each category on or off on its own. The choice is stored on your device (t2f: keys); you can open “Cookie settings” at the bottom of any page at any time and change it. “Advertising” also turns on the Meta Pixel.

## Statistics without cookies {#analytics}

We count visits with Cloudflare Web Analytics. It sets no cookies and stores nothing in your browser. See the [Privacy Policy](/privacy/) for details.

## Optional: Plerdy analytics {#plerdy}

Plerdy (plerdy.com) is a service that shows how people use web pages: click and scroll heatmaps and session recordings. A session recording is not a video or screenshots but a reconstruction of the page and your actions on it: clicks, scrolling and moving between pages. Plerdy also sees your device type, country and the site you came from. Values you type into form fields are masked in your browser before anything is sent; password, email, phone, name and address fields are always masked. We use this data only to understand what works well on the site and what doesn’t.

The Plerdy code loads only when the “Analytics” category is on: you pressed “Accept” in the cookie banner or turned it on in “Cookie settings”. Without your consent Plerdy is not loaded and records nothing. You can withdraw your consent at any time in the same place, “Cookie settings” at the bottom of any page; Plerdy stops after the page reloads.

If your browser sends a Global Privacy Control or Do Not Track signal, Plerdy collects no data about you even after you consent ([details on the Plerdy site](https://www.plerdy.com/do-not-track/)).

| Name | Type | Why | How long |
|---|---|---|---|
| Plerdy visitor ID and technical settings | local storage | a pseudonymous ID to recognise repeat visits, plus the traffic source and settings of the Plerdy code | until you clear the site data |

Who Plerdy is, and where and for how long the data is kept: see the [Privacy Policy](/privacy/#share).

## Optional: Google Analytics {#google-analytics}

Google Analytics shows us visit statistics: pages viewed, how people arrived, device type and approximate location (country or city level). It uses pseudonymous identifiers; Google Analytics 4 does not store IP addresses. It works through a Google tag (Google Tag Manager, container GTM-W73XVK7C) that loads on every page but runs in Google Consent Mode v2: by default all storage is denied, so no Google cookies are set and Google receives only cookieless, non-identifying signals (for example, that a page was loaded), which it may use for aggregate modelling. Google Analytics cookies are set only when the “Analytics” category is on. You can withdraw your consent at any time in “Cookie settings” at the bottom of any page.

| Name | Type | Why | How long |
|---|---|---|---|
| _ga | cookie | a pseudonymous ID to tell visitors apart | up to 2 years |
| _ga_ followed by an ID | cookie | keeps the state of your visit (session) | up to 2 years |

## Optional: advertising (Google Ads) {#google-ads}

With the “Advertising” category on, Google Ads measures which of our ads brought visitors and actions (for example, buying the Pass) and lets us show our ads on Google and YouTube to people who have already visited the site (remarketing). Without your consent the Google tag sets no advertising cookies, as described under Consent Mode above. The site itself still shows no ads from others, and we do not sell data.

| Name | Type | Why | How long |
|---|---|---|---|
| _gcl_au | cookie | links an ad click to an action on the site | 90 days |
| IDE and other Google advertising cookies (google.com, doubleclick.net) | cookie | measuring ads and showing our ads to people who already visited | up to 13 months |

Google’s own policy: [policies.google.com/privacy](https://policies.google.com/privacy); how Google uses data from partner sites: [policies.google.com/technologies/partner-sites](https://policies.google.com/technologies/partner-sites). Who the provider is and where data goes: see the [Privacy Policy](/privacy/#share).

## Optional: advertising (Meta Pixel) {#meta}

When the “Advertising” category is on, the Meta Pixel of Meta Platforms Ireland Limited measures which of our ads on Facebook and Instagram brought visitors and actions: page views, opening the Pass page and starting a Pass checkout. Meta may also use this to show our ads to people who have already visited. The Pixel loads only with your consent and only on time2fest.com; without consent it is not loaded and sets no cookies. If your browser sends a Global Privacy Control or Do Not Track signal, we do not load it even after consent.

The payment happens on Creem’s page, so the Pixel does not see the purchase itself. If you gave this consent before starting the checkout, our server reports the purchase to Meta after payment (Conversions API): the time, the order number, the price and currency, the page address, your browser’s user agent, the _fbp and _fbc identifiers and your email address as a SHA-256 hash, never in plain text. Without consent at the start of the checkout, the purchase is not reported to Meta.

You can withdraw your consent at any time in “Cookie settings” at the bottom of any page: the page reloads, the Pixel stops and its _fbp and _fbc cookies are deleted.

| Name | Type | Purpose | Duration |
|---|---|---|---|
| _fbp | cookie | a pseudonymous browser identifier for measuring our ads | 90 days |
| _fbc | cookie | which click on our ad brought you (from the fbclid parameter of the link) | 90 days |

Meta’s own policy: [facebook.com/privacy/policy](https://www.facebook.com/privacy/policy/). Who this provider is and where the data goes: see the [Privacy Policy](/privacy/#share).

## Optional: video from Facebook {#optional}

When live streams open, Facebook video will be used only as a backup source when a celebration is not available on YouTube. It will be loaded only if you agree in the cookie banner or in “Cookie settings”, and you can withdraw your consent there at any time. Without your consent the Facebook player is not loaded, and Facebook sets no cookies through our site.

The YouTube player uses the privacy-enhanced mode (youtube-nocookie.com): YouTube does not set cookies until you play a video; after that, YouTube’s own policy applies. We set no advertising cookies without your consent; the only ones are those of the optional “Advertising” category above.

## How to delete what is stored {#change}

Clear the site data for time2fest.com in your browser settings. The site will then ask about cookies and suggest a language based on your browser settings again; clearing the data also signs you out on that device.
