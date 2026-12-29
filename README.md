# Jeffi Stores

| <img src="storefront-service/src/app/icon.png" alt="Jeffi Stores" width="72" height="72"> | <img src="infra/docs/assets/jeffi-controller.svg" alt="Jeffi Controller" width="72" height="72"> | <img src="infra/docs/assets/jeffi-commerce.svg" alt="Jeffi Commerce" width="72" height="72"> |
| :---: | :---: | :---: |
| Jeffi Stores | Jeffi Controller | Jeffi Commerce |

E-commerce platform powering [jeffistores.in](https://jeffistores.in), an industrial-hardware store,
and the multi-tenant SaaS that runs stores for other merchants. Next.js on AWS, with a full admin
panel, Razorpay payments, GST invoicing and Delhivery shipping.

```bash
npm run setup               # checks the machine, installs packages, prepares a local database
npm run dev:profile admin   # storefront on :3000, admin at admin.localhost:3000
```

- [Local development](infra/docs/LOCAL_DEVELOPMENT.md) — fast clone, setup, run profiles, troubleshooting
- [Project overview](infra/docs/PROJECT_OVERVIEW.md) — stack, layout, local setup, deployment, environment variables
- [Multi-tenant status](infra/docs/SAAS_MULTITENANT_STATUS.md) — authoritative status for tenants and provisioning
- [Releasing](infra/docs/RELEASING.md)
- [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)

## License

Copyright (c) 2026 Jeffi Stores. Licensed under the [GNU Affero General Public License v3.0](LICENSE)
(`AGPL-3.0-only`): you may use, modify and redistribute this code, including in production. If you
distribute a modified version, or run one as a service that people use over a network, you must
make its source available to those users under the same license. A commercial license, for use
without those conditions, is available from Jeffi Stores at support@jeffistores.in.
This is the source of a live commercial service and is provided without warranty.
