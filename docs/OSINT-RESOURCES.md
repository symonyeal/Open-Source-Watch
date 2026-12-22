# OSINT resources for future projects

As of 2026-12-22. None of these is used by Open-Source-Watch now. They were checked against it on that date, and the only candidate was OpenSanctions, pending a licence check.

Method: the repository descriptions and file lists were read through the GitHub API. The arsenal's 753-tool list (`tools.json`) was searched for shipping, trade, satellite and sanctions terms. No tool was installed or run, and no tool's site was opened.

## The three repositories

All three are MIT-licensed. Star counts and last-push dates are as of 2026-12-22.

| Repository | What it is | Stars | Last push | Fits when |
| --- | --- | --- | --- | --- |
| [smicallef/spiderfoot](https://github.com/smicallef/spiderfoot) | Python tool that automates recon of an organisation's domains, IPs, emails and attack surface; web UI and CLI | 25,722 | 2026-04-13 | Authorised security assessment or threat-intelligence work |
| [rawfilejson/awesome-osint-arsenal](https://github.com/rawfilejson/awesome-osint-arsenal) | List of 753 tools in 26 categories, with installer scripts; `tools.json` holds the list as data | 4,808 | 2026-08-29 | Finding a source for a new data project; use `tools.json`, not the installers |
| [elementalsouls/Claude-OSINT](https://github.com/elementalsouls/Claude-OSINT) | 9 Claude skills for authorised red-team and bug-bounty recon: attack surface, identity providers, cloud exposure, secret patterns, credential checkers | 3,328 | 2026-10-20 | Only an authorised security engagement |

## Leads from the arsenal list

| Tool | Arsenal category | What it offers | Possible project | Before use |
| --- | --- | --- | --- | --- |
| [OpenSanctions](https://opensanctions.org) | company-business | Sanctioned entities consolidated from 200+ sources | Flag sanctioned shipowners or traders on a corridor | Confirm the licence; believed free for non-commercial use only (unverified) |
| [Sentinel Hub](https://sentinel-hub.com/) | geolocation | Multi-source satellite imagery | Port congestion, crop condition, flood or drought extent | Heavy pipeline; check free-tier limits |
| [Maxar](https://maxar.com/) | geolocation | Commercial high-resolution imagery | One-off verification of a site or event | Paid |
| Zoom Earth | geolocation | Near-real-time satellite and weather view | Visual context for a weather-driven disruption | Viewer, not a data feed |
| MarineTraffic, VesselFinder | vehicle-aviation-maritime | Live ship positions | Vessel-level tracking beyond PortWatch transit counts | Commercial; terms likely forbid scraping |
| ADS-B Exchange, FlightAware, FlightRadar24 | vehicle-aviation-maritime | Flight tracking | Air-freight disruption | Check API access and cost |

## Cautions

- Use SpiderFoot and Claude-OSINT only against systems you own or are authorised in writing to test.
- Don't install Claude-OSINT's skills into a general agent setup: they bring credential-checking tools a data project never needs.
- Don't run the arsenal's installer scripts, which install about a hundred tools at once. Take single tools from `tools.json`.
- Check each data source's licence and terms before it goes into a published site.
