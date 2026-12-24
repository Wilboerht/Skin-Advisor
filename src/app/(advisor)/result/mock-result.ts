import type { ComprehensiveResult } from "@/lib/analysis-result";
import type { FaceAnalysisResult } from "@/lib/advisor-utils";

/**
 * Mock 数据：仅用于 /result?status=analyzing&mock=true 本地预览结果页 UI
 */

export const MOCK_RESULT: ComprehensiveResult = {
    skinProfile: {
        type: "sensitive",
        typeLabel: "敏敏派 · 敏感型肌肤",
        concerns: ["屏障薄弱", "泛红易敏", "换季不稳定"],
        skinAge: 24,
    },
    analysis: {
        summary:
            "您的肌肤整体状态良好，属于典型的敏感型肌肤。屏障功能偏薄，对外界刺激反应敏锐，但修护潜力很大。当前最需要的是建立稳定的屏障修护节奏，精简护肤步骤，避免功效叠加带来的负担。",
        details: [
            "面部整体肤色均匀度较好，但两颊可见轻度泛红，提示毛细血管反应性偏高。T 区水油平衡尚可，鼻翼两侧有轻微毛孔粗大迹象。",
            "角质层屏障偏薄，锁水能力中等偏下，干燥环境下容易出现紧绷感。",
            "眼周状态良好，无明显细纹，但存在轻度暗沉，与作息规律性相关。",
            "光老化程度较低，说明日常防晒习惯有效，建议继续保持。",
        ],
        lifestyleTips: [
            "保持规律作息，23:00 前入睡有助于屏障自我修护。",
            "换季前 2 周提前切换为精简护肤方案，降低敏感爆发概率。",
            "饮食中增加 Omega-3 摄入（深海鱼、亚麻籽），有助于改善肌肤炎症反应。",
        ],
    },
    products: [
        {
            id: "mock-cleanser",
            name: "氨基酸温和洁面乳",
            category: "洁面",
            description: "采用氨基酸表活体系，pH 5.5 弱酸性配方，泡沫细腻易冲洗。温和清洁面部多余油脂与污垢，洗后不紧绷，适合敏感肌与干性肌日常早晚洁面。",
            reason: "氨基酸体系 pH5.5 弱酸性，清洁力适中不伤屏障，是敏感肌晨间洁面的安全选择。",
            image: "/images/products/Foam Cleanser.svg",
            price: "¥89",
            keyIngredients: ["氨基酸表活", "泛醇 B5", "甘油"],
            benefits: ["温和清洁", "不紧绷", "屏障友好"],
            source: "persona",
        },
        {
            id: "mock-serum",
            name: "神经酰胺屏障修护精华",
            category: "精华",
            description: "以神经酰胺 NP、胆固醇与脂肪酸 3:1:1 配比模拟皮脂膜结构，搭配马齿苋提取物与透明质酸钠，帮助修护受损屏障、舒缓泛红并补充水分，适合敏感与换季不稳定肌肤。",
            reason: "神经酰胺 + 胆固醇 + 脂肪酸 3:1:1 黄金配比，模拟皮脂膜结构，直接修补屏障缺口。",
            image: "/images/products/Serum.svg",
            price: "¥168",
            keyIngredients: ["神经酰胺 NP", "马齿苋提取物", "透明质酸钠"],
            benefits: ["屏障修护", "舒缓泛红", "深层锁水"],
            source: "persona",
        },
        {
            id: "mock-cream",
            name: "舒缓修护面霜",
            category: "面霜",
            description: "精简 11 项成分的无水配方，核心为角鲨烷、红没药醇与尿囊素，质地柔润好推开，夜间封层锁水并舒缓肌肤干燥不适，适合屏障脆弱期使用。",
            reason: "无水纯净配方，成分表仅 11 项，最大限度降低刺激风险，夜间封层锁住修护成果。",
            image: "/images/products/Face Cream.svg",
            price: "¥139",
            keyIngredients: ["角鲨烷", "红没药醇", "尿囊素"],
            benefits: ["夜间修护", "精简配方", "长效保湿"],
            source: "persona",
        },
        {
            id: "mock-sunscreen",
            name: "物理防晒乳 SPF50+",
            category: "防晒",
            description: "纯物理防晒体系（氧化锌 + 二氧化钛），SPF50+ 广谱防护，复配维生素 E 抗氧化；质地轻薄易推开，日常通勤使用，适合敏感肌日间防护。",
            reason: "纯物理防晒剂（氧化锌 + 二氧化钛），不被皮肤吸收，敏感肌日间防护的第一选择。",
            image: "/images/products/Sunscreen.svg",
            price: "¥128",
            keyIngredients: ["氧化锌", "二氧化钛", "维生素 E"],
            benefits: ["高倍防护", "物理防晒", "不刺激"],
            source: "persona",
        },
    ],
    dataSource: "comprehensive",
    persona: "sensitive",
    reportVersion: 2,
    consultantReport: {
        overview:
            "整体看你的底子不错，肤色均匀度与光老化控制得挺好，说明日常防晒是有效的。当前最需要关注的是两颊的屏障状态与眼周暗沉：泛红不算严重，但反复出现说明屏障还在修复期。先稳住修护节奏，其他功效可以晚一点再加。",
        issues: [
            {
                title: "两颊轻度泛红与屏障偏薄",
                severity: "moderate",
                observation:
                    "敏感度 45 分（需关注），两颊区域观察到轻度泛红、纹理偏薄，皮肤在温度变化时反应较明显。",
                directCauses:
                    "角质层砖墙结构不够致密，锁水能力下降，外界刺激更容易穿透皮肤触发炎症反应，表现为泛红和紧绷。",
                indirectCauses:
                    "你提到经常熬夜（睡眠较差），夜间屏障修复时间不足；加上换季期间环境湿度变化，泛红更容易反复。",
                skincarePlan:
                    "早间用温水或氨基酸洁面，之后使用含神经酰胺NP（修护屏障）的精华与含泛醇（舒缓刺激）的面霜；夜间在修护精华后叠加含角鲨烷（锁水封层）的面霜，每日早晚各一次，暂停酸类与多重功效叠加。",
                lifestylePlan:
                    "尽量在 23:00 前入睡，保证 7 小时睡眠；换季前两周把护肤步骤精简到洁面+修护+防晒三步，减少新产品的引入频率。",
                medicalBoundary:
                    "如果泛红伴随持续灼热、脱屑或使用基础护肤品也刺痛超过一周，建议到皮肤科面诊评估屏障受损程度；目前无这些信号，坚持修护观察即可。",
                relatedDimensions: ["sensitivity", "waterOil"],
            },
            {
                title: "眼周轻度暗沉",
                severity: "mild",
                observation:
                    "眼周状态 62 分，观察到轻度色素与循环型暗沉，未见明显细纹。",
                directCauses:
                    "眼周皮肤较薄，微循环偏慢时血液代谢产物堆积，会在视觉上呈现青褐色暗沉。",
                indirectCauses:
                    "作息不规律是主要加重因素；你平时的日晒防护做得不错，光老化型暗沉可能性较低。",
                skincarePlan:
                    "早晚使用含烟酰胺（提亮肤色、改善暗沉）的眼部产品，点涂后无名指轻按至吸收，每日两次；白天配合防晒时注意眼周补涂。",
                lifestylePlan:
                    "保证睡眠时长，睡前减少屏幕使用；午间可做 1-2 分钟眼周热敷促进循环。",
                medicalBoundary: "",
                relatedDimensions: ["darkCircles"],
            },
        ],
        strengths: [
            "光老化 79 分、色斑 82 分，说明日常防晒与基础护理到位，这是抗老最重要的底子。",
        ],
        routineNote:
            "你的敏敏派既定早晚方案方向正确，本次只需把修护精华提前到洁面后第一步，并暂停任何酸类护理两周。",
        productReasons: [
            {
                id: "mock-serum",
                reason: "针对你两颊的泛红与屏障偏薄，这款含神经酰胺NP的修护精华正好对应日常屏障修护需求。",
            },
            {
                id: "mock-cream",
                reason: "精简配方适合你当前屏障修复期，夜间封层锁住前面修护精华的成果。",
            },
        ],
    },
};

export const MOCK_FACE_ANALYSIS: FaceAnalysisResult = {
    skinType: {
        type: "sensitive",
        confidence: 0.87,
        description: "敏感型肌肤，屏障偏薄，易泛红",
    },
    skinAge: {
        estimated: 24,
        range: [22, 26],
        factors: ["光老化程度低", "弹性良好", "眼周无明显细纹"],
    },
    scoring: {
        version: 2,
        overallScore: 72,
        scoredDimensions: 10,
        totalDimensions: 10,
        lowConfidenceDimensions: [],
        notVisibleDimensions: [],
        insufficient: false,
    },
    gender: { value: "female", confidence: 0.92 },
    dimensions: {
        waterOil: { score: 68, percentile: 62, grade: "good", details: "T 区轻微偏油，两颊偏干" },
        skinTone: { score: 74, percentile: 70, grade: "good", details: "整体均匀，两颊轻度泛红" },
        spots: { score: 82, percentile: 78, grade: "excellent", details: "未见明显色斑" },
        wrinkles: { score: 85, percentile: 80, grade: "excellent", details: "无明显细纹" },
        uvDamage: { score: 79, percentile: 75, grade: "good", details: "光老化程度较低" },
        sensitivity: { score: 45, percentile: 38, grade: "fair", details: "屏障偏薄，易受刺激" },
        darkCircles: { score: 62, percentile: 55, grade: "good", details: "轻度暗沉" },
        firmness: { score: 80, percentile: 76, grade: "good", details: "弹性良好" },
        acne: { score: 76, percentile: 72, grade: "good", details: "鼻翼轻微毛孔粗大", blackheads: 65, pimples: 88 },
        radiance: { score: 71, percentile: 66, grade: "good", details: "光泽度中等偏上" },
    },
    overallScore: 72,
    summary:
        "您的肌肤综合评分 72 分，整体状态良好。屏障耐受度是当前最需要关注的短板，建议以屏障修护为核心策略，配合精简护肤流程，并持续观察复测。",
    recommendations: [
        "早晚使用氨基酸系温和洁面，水温控制在 32-35°C。",
        "护肤步骤精简至 3 步以内：洁面 → 修护精华 → 面霜/防晒。",
        "每周使用 1-2 次含神经酰胺的修护面膜，强化屏障。",
        "避免含酒精、香精、高浓度果酸的产品。",
        "坚持每日防晒，优先选择纯物理防晒剂产品。",
    ],
    skinConditions: [
        {
            condition: "面部泛红",
            severity: "mild",
            area: "两颊",
            description: "毛细血管反应性偏高，温度变化时明显",
        },
        {
            condition: "屏障受损",
            severity: "mild",
            area: "全脸",
            description: "角质层偏薄，锁水能力中等偏下",
        },
    ],
    zoneAnalysis: {
        forehead: { condition: "状态稳定，无明显问题", advice: "维持当前护理节奏即可", oil: 45, texture: 78 },
        tZone: { condition: "鼻翼两侧毛孔轻微粗大", advice: "每日使用含壬二酸（疏通毛孔、改善粗糙）的温和洁面，避免过度去脂", oil: 62, texture: 70 },
        leftCheek: { condition: "轻度泛红，屏障偏薄", advice: "重点修护区域：使用含神经酰胺NP（修补屏障、减少泛红）的乳霜加强保湿封层", redness: 48, texture: 65 },
        rightCheek: { condition: "轻度泛红，与左颊对称", advice: "与左脸颊一致的修护策略：使用含神经酰胺NP（修补屏障、减少泛红）的乳霜加强保湿封层", redness: 45, texture: 67 },
        eyeArea: { condition: "轻度暗沉", advice: "规律作息，可搭配含烟酰胺（提亮肤色、改善暗沉）的眼部产品", darkCircles: 40 },
        jawline: { condition: "状态良好", advice: "注意卸妆彻底，避免残留", texture: 80 },
    },
};
