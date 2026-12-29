import { mkdir, writeFile } from "node:fs/promises";

const username = process.env.GITHUB_USER_NAME;
const token = process.env.GITHUB_TOKEN;

if (!username) {
    throw new Error("GITHUB_USER_NAME is required.");
}

if (!token) {
    throw new Error("GITHUB_TOKEN is required.");
}

const numberFormat = new Intl.NumberFormat("pt-BR");
const percentageFormat = new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 1,
});
const languageColors = {
    "C#": "#178600",
    "C++": "#f34b7d",
    CSS: "#563d7c",
    Go: "#00add8",
    HTML: "#e34c26",
    Java: "#b07219",
    JavaScript: "#f1e05a",
    Python: "#3572a5",
    Shell: "#89e051",
    TypeScript: "#3178c6",
};

async function getJson(path) {
    const response = await fetch(`https://api.github.com${path}`, {
        headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "X-GitHub-Api-Version": "2022-11-28",
        },
    });

    if (!response.ok) {
        throw new Error(`GitHub API returned ${response.status} for ${path}.`);
    }

    return response.json();
}

function escapeXml(value) {
    return String(value).replace(/[&<>"']/g, (character) => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&apos;",
        };

        return entities[character];
    });
}

async function getRepositories() {
    const repositories = [];

    for (let page = 1; ; page += 1) {
        const currentPage = await getJson(
            `/users/${encodeURIComponent(username)}/repos?type=owner&per_page=100&sort=updated&page=${page}`,
        );

        if (!Array.isArray(currentPage)) {
            throw new TypeError("GitHub API returned an invalid repository list.");
        }

        repositories.push(...currentPage);

        if (currentPage.length < 100) {
            return repositories;
        }
    }
}

async function getLanguageTotals(repositories) {
    const totals = new Map();

    for (let index = 0; index < repositories.length; index += 8) {
        const batch = repositories.slice(index, index + 8);
        const languageMaps = await Promise.all(
            batch.map((repository) =>
                getJson(
                    `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repository.name)}/languages`,
                ),
            ),
        );

        for (const languageMap of languageMaps) {
            for (const [language, bytes] of Object.entries(languageMap)) {
                totals.set(language, (totals.get(language) ?? 0) + bytes);
            }
        }
    }

    return [...totals.entries()].sort((first, second) => second[1] - first[1]);
}

function statsCard(profile, repositories) {
    const originalRepositories = repositories.filter((repository) => !repository.fork);
    const stars = originalRepositories.reduce(
        (total, repository) => total + repository.stargazers_count,
        0,
    );
    const metrics = [
        ["Repositórios públicos", numberFormat.format(profile.public_repos)],
        ["Estrelas", numberFormat.format(stars)],
        ["Seguidores", numberFormat.format(profile.followers)],
    ];
    const cards = metrics
        .map(([label, value], index) => {
            const x = 18 + index * 152;
            return `
                <rect x="${x}" y="58" width="140" height="98" rx="8" fill="#24283b"/>
                <text x="${x + 12}" y="88" fill="#a9b1d6" font-size="12">${escapeXml(label)}</text>
                <text x="${x + 12}" y="128" fill="#c0caf5" font-size="26" font-weight="700">${escapeXml(value)}</text>
            `;
        })
        .join("");

    return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180" role="img" aria-labelledby="title description">
    <title id="title">Resumo do GitHub de ${escapeXml(username)}</title>
    <desc id="description">Quantidade de repositórios públicos, estrelas e seguidores.</desc>
    <rect x="1" y="1" width="478" height="178" rx="12" fill="#1a1b27" stroke="#414868"/>
    <text x="20" y="34" fill="#c0caf5" font-family="Arial, sans-serif" font-size="16" font-weight="700">Resumo do GitHub</text>
    ${cards}
</svg>`;
}

function languagesCard(languages) {
    const topLanguages = languages.slice(0, 5);
    const totalBytes = languages.reduce((total, [, bytes]) => total + bytes, 0);
    const rows = topLanguages
        .map(([language, bytes], index) => {
            const y = 67 + index * 22;
            const percentage = totalBytes === 0 ? 0 : (bytes / totalBytes) * 100;
            const barWidth = Math.max(3, Math.round((percentage / 100) * 245));
            const color = Object.hasOwn(languageColors, language)
                ? languageColors[language]
                : "#7aa2f7";
            const label = language.length > 16 ? `${language.slice(0, 13)}...` : language;

            return `
                <text x="22" y="${y}" fill="#a9b1d6" font-family="Arial, sans-serif" font-size="12">${escapeXml(label)}</text>
                <rect x="145" y="${y - 9}" width="245" height="8" rx="4" fill="#24283b"/>
                <rect x="145" y="${y - 9}" width="${barWidth}" height="8" rx="4" fill="${color}"/>
                <text x="405" y="${y}" fill="#c0caf5" font-family="Arial, sans-serif" font-size="11">${percentageFormat.format(percentage)}%</text>
            `;
        })
        .join("");
    const content = rows || `
        <text x="22" y="78" fill="#a9b1d6" font-family="Arial, sans-serif" font-size="12">Não há dados públicos de linguagens.</text>
    `;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180" role="img" aria-labelledby="title description">
    <title id="title">Linguagens mais usadas por ${escapeXml(username)}</title>
    <desc id="description">Distribuição das linguagens nos repositórios públicos.</desc>
    <rect x="1" y="1" width="478" height="178" rx="12" fill="#1a1b27" stroke="#414868"/>
    <text x="20" y="34" fill="#c0caf5" font-family="Arial, sans-serif" font-size="16" font-weight="700">Linguagens mais usadas</text>
    ${content}
</svg>`;
}

const profile = await getJson(`/users/${encodeURIComponent(username)}`);
const repositories = await getRepositories();
const languageRepositories = repositories.filter((repository) => !repository.fork);
const languages = await getLanguageTotals(languageRepositories);

await mkdir("dist", { recursive: true });
await Promise.all([
    writeFile("dist/github-profile-stats.svg", statsCard(profile, repositories), "utf8"),
    writeFile("dist/github-profile-languages.svg", languagesCard(languages), "utf8"),
]);

console.log(`Generated profile stats cards for ${username}.`);
