import type { TurningPointsResult } from "@/core/schemas/turning-points";

const point = (
  year: number,
  title: string,
  context: string,
  stakes: string,
  whatActuallyHappened: string,
) => ({
  id: `y${year}`,
  year,
  title,
  context,
  stakes,
  whatActuallyHappened,
  confidence: "high" as const,
});

export const curatedExamples: Record<string, TurningPointsResult> = {
  "Tim Cook": {
    status: "ok",
    canonicalName: "Tim Cook",
    candidates: null,
    points: [
      point(
        1998,
        "Leaving Compaq for a struggling Apple",
        "Tim Cook is a senior executive at Compaq, the world's largest PC maker. Steve Jobs has just returned to Apple, which is losing money, carries bloated inventory and runs its own factories and warehouses. Jobs offers Cook the job of running Apple's worldwide operations.",
        "A safe, senior role at the market leader versus a company many expect to fail.",
        "Cook joined Apple in March 1998. He closed Apple's own factories and warehouses, moved production to contract manufacturers and cut inventory from weeks to days. The lean supply chain he built became one of Apple's core strengths.",
      ),
      point(
        2011,
        "Taking over from Steve Jobs",
        "In August 2011 Steve Jobs resigns as CEO because of his illness and Tim Cook, until then chief operating officer, is named CEO. Jobs dies in October. Investors and the press doubt that Apple can keep innovating without its founder.",
        "Keeping Jobs' product culture while putting his own stamp on the company, under intense scrutiny.",
        "Cook kept the product focus, reinstated a dividend and share buybacks in 2012, expanded into services and wearables such as the Apple Watch (2015), and in 2018 Apple became the first US company valued at $1 trillion.",
      ),
      point(
        2016,
        "Refusing to unlock the San Bernardino iPhone",
        "In February 2016 a federal magistrate judge orders Apple to help the FBI unlock an iPhone 5C used by one of the San Bernardino shooters, by writing software that disables its security protections. Politicians and part of the public demand that Apple comply.",
        "Public pressure and national security arguments versus the privacy and security of every iPhone user.",
        "Cook refused in a public letter to customers, arguing the tool would be a backdoor that could be used against everyone. In March 2016 the FBI dropped the case after a third party unlocked the phone. Privacy became a defining part of Apple's brand.",
      ),
    ],
  },
  "Satya Nadella": {
    status: "ok",
    canonicalName: "Satya Nadella",
    candidates: null,
    points: [
      point(
        2014,
        "Becoming CEO and going cloud-first",
        "In February 2014 Satya Nadella becomes Microsoft's third CEO. The company's identity and profits revolve around Windows, it has missed mobile, and Amazon leads the cloud market. Nadella has run the server and cloud business.",
        "Protecting the Windows franchise versus betting the company on cloud services and other platforms.",
        "Nadella declared a mobile-first, cloud-first strategy, released Office for iPad within weeks and put Azure and Office 365 at the centre of Microsoft. The cloud became Microsoft's main growth engine and its market value rose many times over.",
      ),
      point(
        2016,
        "Buying LinkedIn",
        "In 2016 Microsoft looks for ways to connect its productivity software with professional networks and data. LinkedIn, the largest professional network, is available, but at a very high price.",
        "Microsoft's largest acquisition ever and the risk of overpaying versus owning the professional graph.",
        "In June 2016 Microsoft agreed to buy LinkedIn for about $26.2 billion, its largest acquisition at the time; the deal closed in December 2016. LinkedIn was kept largely independent and kept growing inside Microsoft.",
      ),
      point(
        2019,
        "The $1 billion bet on OpenAI",
        "In 2019 OpenAI, a young AI research lab, needs huge amounts of computing power. Microsoft has its own AI research but no breakthrough product. A partnership would tie Azure to an outside lab with an unusual structure.",
        "A large, uncertain investment in an outside lab versus building AI capabilities only in-house.",
        "In July 2019 Microsoft invested $1 billion in OpenAI and became its exclusive cloud provider. The partnership deepened in later years and put OpenAI's models into Azure and Microsoft's Copilot products, making Microsoft a leader of the generative AI wave.",
      ),
    ],
  },
  "Indra Nooyi": {
    status: "ok",
    canonicalName: "Indra Nooyi",
    candidates: null,
    points: [
      point(
        1997,
        "Spinning off the restaurants",
        "Indra Nooyi is PepsiCo's head of corporate strategy. PepsiCo owns Pizza Hut, KFC and Taco Bell, capital-hungry restaurant chains that compete for investment with its drinks and snacks and make rival chains reluctant to sell Pepsi.",
        "Giving up a large part of the company's revenue versus focusing on packaged drinks and snacks.",
        "PepsiCo spun off its restaurants in 1997 as Tricon Global Restaurants, later Yum! Brands. Nooyi was a key architect of the move, which let PepsiCo focus on its packaged-goods business.",
      ),
      point(
        2000,
        "Winning Quaker Oats and Gatorade",
        "In late 2000 Quaker Oats, owner of Gatorade, is in play. Coca-Cola has just walked away from a deal. PepsiCo's executives, Nooyi among them, have to decide how much to pay and how to sell the deal to shareholders.",
        "A very large all-stock deal and dilution versus owning the leading sports drink.",
        "PepsiCo agreed in December 2000 to buy Quaker Oats in an all-stock deal of about $13.4 billion, completed in August 2001. Nooyi was central to the negotiations, was named president and CFO in 2001, and Gatorade became one of PepsiCo's biggest brands.",
      ),
      point(
        2006,
        "Performance with Purpose",
        "In 2006 Nooyi becomes PepsiCo's CEO. Sugary drinks and salty snacks face growing criticism over obesity and health, and investors expect steady quarterly growth.",
        "Reshaping the portfolio toward healthier products and sustainability versus short-term earnings pressure.",
        "Nooyi launched Performance with Purpose, shifting investment toward healthier products and reducing environmental impact. She resisted an activist's push to split the company in the mid-2010s. Revenue grew from about $35 billion in 2006 to over $60 billion by the time she stepped down in 2018.",
      ),
    ],
  },
  "Jensen Huang": {
    status: "ok",
    canonicalName: "Jensen Huang",
    candidates: null,
    points: [
      point(
        1993,
        "Founding NVIDIA",
        "Jensen Huang is a director at LSI Logic. With Chris Malachowsky and Curtis Priem he believes that 3D graphics for PCs and games will become a large market, and that a dedicated chip company can win it.",
        "A stable career versus a start-up in a crowded, unproven graphics chip market.",
        "NVIDIA was founded in April 1993. Its first product struggled and the company nearly failed, but the RIVA 128 in 1997 saved it, and the GeForce 256 in 1999 was marketed as the first GPU. NVIDIA went public in 1999.",
      ),
      point(
        2006,
        "Making GPUs programmable with CUDA",
        "By 2006 NVIDIA's GPUs are powerful parallel processors used almost only for games. Making them programmable for general computing would add cost to every chip and needs years of investment in software, with no clear market.",
        "Years of costs and investor scepticism versus opening a new market for GPUs beyond graphics.",
        "NVIDIA introduced CUDA in November 2006 and kept investing in it for years with little payoff. CUDA became the standard way to program GPUs for scientific computing and later for deep learning.",
      ),
      point(
        2012,
        "Betting the company on AI",
        "In 2012 the AlexNet neural network, trained on two NVIDIA gaming GPUs, wins the ImageNet competition by a wide margin. Huang has to decide how far to steer NVIDIA toward deep learning, still a niche research field.",
        "Redirecting engineering and strategy to an unproven field versus staying focused on the gaming business.",
        "Huang made AI a company priority, launching libraries such as cuDNN in 2014 and the DGX-1 AI system in 2016. NVIDIA's data center business later became its largest by far.",
      ),
    ],
  },
};
