# Sample story

One unedited game, so the story can be judged without spending quota. Played on 07.12 through the API of this code, local server, real models (facts: curated example; story: Groq `gpt-oss-120b`). The three decisions were typed by the tester; the rest is model output.

**Leader and turning point:** Satya Nadella — 2014 Becoming CEO and going cloud-first

**What this run shows, good and bad:**

- Each consequence follows the typed decision, metrics move with it, and dates move forward (Feb 2014 → Aug 2014 → Jan 2015).
- "What really happened" is the stored fact text, not story-model output.
- Weak spots, listed in the README limitations:
  - the numbers in scenes are game fiction;
  - an invented first name ("Peter");
  - an "Azure AI assistant" in early 2015 stretches the period;
  - the round 2 decision ignores the offered options, and the model still follows it.

---

## Round 1: The CEO's First Crossroads (Redmond, Washington – February 2014, Boardroom)

You sit at the head of the mahogany table, the newly signed CEO contract warm under your hand. The board has just finished a terse briefing: Windows revenue has slipped 7% YoY, the Surface line is bleeding cash, and the mobile OS market is dominated by Android and iOS. Meanwhile, your Azure team shows a 40% quarterly growth, but Amazon Web Services already commands 30% of the cloud market. The CFO warns that the next fiscal year must deliver a 5% profit margin improvement, or the board will consider a leadership shake‑up. The board chair, John Thompson, looks to you for a bold direction.
**Pressure:** You have less than 48 hours before the board votes on the strategic roadmap, and analysts are already speculating on your first move. A misstep could trigger a shareholder revolt or a massive talent exodus.
**Options:** Double down on Windows, launch a new OS version and cut cloud spend. | Shift the majority of R&D budget to Azure, rebrand Microsoft as a cloud‑first company. | Adopt a hybrid approach: keep Windows as a platform while aggressively expanding Azure partnerships.

> Decision: Make cloud the priority: move the best engineers and budget from Windows to Azure, and tell the board why.
> You announce an immediate reallocation: 30% of the Windows engineering headcount and half of the FY14 R&D budget shift to Azure. The board sighs, the CFO frowns at the short‑term cash hit, but the Azure leadership applauds. Within two quarters, Azure’s quarterly revenue jumps to 55% year‑over‑year, while Windows‑only projects miss targets, prompting a 4% dip in Windows license sales. Your bold move earns praise from developers and analysts as a decisive pivot, boosting your personal reputation inside and outside Microsoft. However, the Surface division’s cash burn accelerates, and a handful of Windows‑focused engineers voice frustration, nudging morale in those teams down.
> **Metrics:** {"cash":-1,"morale":1,"reputation":1}

## Round 2: Balancing the Surface Gamble (Redmond, Washington – August 2014, Executive Strategy Room)

Six months into your cloud‑first shift, Azure is gaining market share, but the Surface line is hemorrhaging $800 million annually and its roadmap stalls without the engineers you pulled. The CFO presents a stark forecast: if Surface losses continue, the board will demand a divestiture or a deep price cut, threatening overall profit margins. Meanwhile, the head of hardware, Peter, argues that a refreshed Surface could showcase Azure’s capabilities and revive the Windows ecosystem. The board chair, John Thompson, asks you to decide whether to double down on Surface with fresh resources or to cut the line and redirect its remaining budget to cloud services.
**Pressure:** Profit margin pressure from the board; brand perception risk if Surface fails; opportunity cost of reallocating scarce cash.
**Options:** Allocate $300 million to revamp Surface, keep its engineering team, and position it as a premium Azure‑integrated device. | Write off Surface, shut down its line, and move the remaining budget and staff to Azure to accelerate cloud growth.

> Decision: Open Office on iPhone and Android now, free for basic use, even if it hurts Windows sales this year.
> You announce that Microsoft Office will be released on iOS and Android this quarter, with the basic tier free for all users. The move triggers an immediate backlash from the Windows sales team; enterprise contracts that bundled Office with Windows are renegotiated, and Windows license revenue falls 3% in Q3. However, the free mobile apps quickly climb to 30 million active users, generating buzz and positioning Microsoft as a cross‑platform productivity leader. Analysts commend the boldness, lifting your personal reputation and the company’s market‑perception score. The CFO warns that the surge in cloud‑linked subscriptions will not offset the short‑term cash hit, and the hardware group’s morale dips as resources are diverted to mobile development, but the Azure sales team feels energized by the influx of new cloud users.
> **Metrics:** {"cash":-1,"morale":-1,"reputation":1}

## Round 3: The Azure‑Hardware Integration Dilemma (Redmond, Washington – January 2015, Boardroom)

Six months after the mobile Office launch, Azure’s annual revenue has grown 28% and the free Office apps have seeded millions of new Azure identities. The hardware division, still bleeding cash, proposes a new Surface Pro that ships with a pre‑installed, tightly integrated Azure AI assistant, promising a premium price and a showcase of cloud‑first hardware. The CFO warns that the projected $1.2 billion R&D spend will strain the balance sheet, especially after the recent cash dip from the mobile Office rollout. The board is split: some see a chance to revive hardware and lock customers into the Azure ecosystem, others fear further dilution of focus from cloud services. You must decide whether to green‑light the integrated Surface Pro with full Azure features, or to halt the hardware push and pour the remaining budget into expanding Azure data centers and AI services.
**Pressure:** Quarterly earnings are due in two months; investors expect continued Azure growth, while the hardware team needs a decisive win to justify its existence.
**Options:** Approve the new Surface Pro with Azure AI, allocating the full R&D budget. | Delay the hardware launch, redirect the $1.2 billion to Azure data‑center expansion and AI talent. | Launch a limited‑edition Surface Pro with only core Azure integration, cutting R&D spend by half. | Sell the Surface line to a third‑party OEM and invest the proceeds entirely in Azure.

> Decision: Hold a company-wide meeting, admit we were wrong to fight Linux, and ship our tools on every platform.
> You call an all‑hands town hall, broadcast live to every Microsoft office and to the world. You acknowledge that the company’s historic antagonism toward Linux and open‑source has cost credibility, and you announce that Visual Studio, .NET, Office web apps, and Azure SDKs will be released on Linux, macOS, iOS, and Android within the next 12 months, all at no licensing fee for developers. The board watches uneasily as you divert a portion of the remaining R&D budget—about $200 million—from the Surface‑Pro AI project to the cross‑platform tooling effort and cancel the $1.2 billion Azure‑integrated Surface plan. The CFO sighs at the further cash strain; quarterly cash flow drops another 3%. Developers worldwide applaud, flooding GitHub with contributions and boosting Azure sign‑ups by 12 % in Q2. However, the hardware team’s morale plummets, many senior engineers resign, and the Surface line stalls, leaving Microsoft without a flagship device for two years. The move reshapes Microsoft’s identity as an open‑platform cloud leader, but the short‑term financial hit and loss of hardware momentum weigh heavily on the balance sheet.
> **Metrics:** {"cash":-2,"morale":-1,"reputation":2}

## Ending

By late 2016, Microsoft’s Azure revenue continues its double‑digit growth, now accounting for over a third of total company revenue. The open‑source tooling strategy earns the company a reputation as a collaborative platform, attracting millions of developers and a surge in SaaS subscriptions. The Surface hardware line, however, remains dormant until a modest tablet resurfaces in 2017, lacking the premium AI integration that could have differentiated it. The company’s market valuation climbs steadily, driven by cloud and subscription services, but the missed hardware opportunity leaves a gap in its device ecosystem that competitors later exploit.
**Verdict:** Your bold admission and open‑source pivot cemented Microsoft’s transformation into a cloud‑centric, developer‑friendly powerhouse, but the abandonment of the integrated Surface Pro sacrificed a potential hardware renaissance and deepened short‑term cash pressures.
**Your path vs. history:** In reality, Satya Nadella focused on a mobile‑first, cloud‑first strategy, quickly bringing Office to iPad, expanding Azure and Office 365, and later revitalized the Surface line with incremental updates while keeping a strong hardware investment. The actual path kept a modest hardware roadmap alongside aggressive cloud growth, leading to a smoother financial transition and a later, more successful Surface resurgence. Your alternate path accelerates the open‑source embrace but eliminates the high‑margin hardware showcase, resulting in a leaner but less diversified Microsoft.
**What really happened:** Nadella declared a mobile-first, cloud-first strategy, released Office for iPad within weeks and put Azure and Office 365 at the centre of Microsoft. The cloud became Microsoft's main growth engine and its market value rose many times over.
