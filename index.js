const {
    Client,
    GatewayIntentBits,
    Partials,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    Events
} = require("discord.js");
const axios = require("axios");
const fs = require("fs");

// =========================
// CONFIG DISCORD
// =========================
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers
    ],
    partials: [Partials.Message]
});

// =========================
// BARÈMES ATTAQUE / DÉFENSE / TEMPO
// =========================
const attaque = {
    1: { 5: 1750, 4: 1000, 3: 400, 2: 150, 1: 115, 0: 50 },
    2: { 5: 1500, 4: 875, 3: 350, 2: 137, 1: 105, 0: 50 },
    3: { 5: 1250, 4: 750, 3: 300, 2: 125, 1: 95, 0: 50 },
    4: { 5: 1000, 4: 625, 3: 250, 2: 112, 1: 85, 0: 50 },
    5: { 5: 750, 4: 500, 3: 200, 2: 100, 1: 75, 0: 50 }
};

const defense = {
    1: { 5: 2200, 4: 750, 3: 400, 2: 150, 1: 65 },
    2: { 5: 1900, 4: 650, 3: 350, 2: 125, 1: 55 },
    3: { 5: 1600, 4: 550, 3: 300, 2: 100, 1: 45 },
    4: { 5: 1300, 4: 450, 3: 250, 2: 75, 1: 35 },
    5: { 5: 1000, 4: 350, 3: 200, 2: 50, 1: 25 }
};

const tempo = {
    "5-10": 100,
    "10-20": 200,
    "20-25": 300,
    "25-30": 350,
    "30+": 400,
    "50+": 750
};

// =========================
// CONFIG GITHUB (pour backup uniquement)
// =========================
const owner = "Gbot01";
const repo = "cqls-bot";
const filePath = "saison.json";
const token = process.env.GITHUB_TOKEN;

// =========================
// SAISON LOCALE + HISTORIQUE DES VALIDATIONS
// =========================
const SAISON_FILE = "./saison.json";
const SAISON_FORMAT = "cqls-saison-v2";

let saison = {};
let validations = {};
let pendingScreens = {};
let pendingScreensScannedGuilds = {};

function saisonSnapshot() {
    return {
        format: SAISON_FORMAT,
        points: saison,
        validations,
        pendingScreens,
        pendingScreensScannedGuilds
    };
}

function loadLocalSaison() {
    if (!fs.existsSync(SAISON_FILE)) return;

    const data = JSON.parse(fs.readFileSync(SAISON_FILE, "utf8"));

    if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("Format de saison.json invalide");
    }

    if (data.format === SAISON_FORMAT) {
        if (
            !data.points ||
            !data.validations ||
            typeof data.points !== "object" ||
            typeof data.validations !== "object" ||
            Array.isArray(data.points) ||
            Array.isArray(data.validations)
        ) {
            throw new Error("Données de saison.json invalides");
        }

        if (
            data.pendingScreens !== undefined &&
            (!data.pendingScreens ||
                typeof data.pendingScreens !== "object" ||
                Array.isArray(data.pendingScreens))
        ) {
            throw new Error("Historique des screens en attente invalide");
        }

        if (
            data.pendingScreensScannedGuilds !== undefined &&
            (!data.pendingScreensScannedGuilds ||
                typeof data.pendingScreensScannedGuilds !== "object" ||
                Array.isArray(data.pendingScreensScannedGuilds))
        ) {
            throw new Error("État du scan des screens invalide");
        }

        saison = data.points;
        validations = data.validations;
        pendingScreens = data.pendingScreens || {};
        pendingScreensScannedGuilds = data.pendingScreensScannedGuilds || {};
    } else {
        const ancienFormatValide = Object.entries(data).every(
            ([id, points]) =>
                /^\d+$/.test(id) &&
                typeof points === "number" &&
                Number.isFinite(points)
        );

        if (!ancienFormatValide) {
            throw new Error("Ancien format de saison.json non reconnu");
        }

        saison = data;
        validations = {};
        pendingScreens = {};
        pendingScreensScannedGuilds = {};
    }
}

function saveLocalSaison() {
    const tmp = `${SAISON_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(saisonSnapshot(), null, 2), "utf8");
    fs.renameSync(tmp, SAISON_FILE);
}

function modifierSaison(modification) {
    const ancienneSaison = { ...saison };
    const anciennesValidations = { ...validations };
    const anciensPendingScreens = { ...pendingScreens };
    const anciensScans = { ...pendingScreensScannedGuilds };

    try {
        modification();
        saveLocalSaison();
    } catch (error) {
        saison = ancienneSaison;
        validations = anciennesValidations;
        pendingScreens = anciensPendingScreens;
        pendingScreensScannedGuilds = anciensScans;
        throw error;
    }
}

function extraireIdScreenEnAttente(messageBot) {
    if (!client.user || messageBot.author.id !== client.user.id) return null;

    const customIds = messageBot.components.flatMap(row =>
        row.components.map(component => component.customId).filter(Boolean)
    );

    const boutonValider = customIds.find(id => /^valider_\d+$/.test(id));
    if (!boutonValider) return null;

    const screenId = boutonValider.slice("valider_".length);

    if (!customIds.includes(`refuser_${screenId}`)) return null;

    const messageReference = messageBot.reference?.messageId;
    if (messageReference && messageReference !== screenId) return null;

    return screenId;
}

// Seuls ces salons servent au ladder : attaque, défense et tempo.
function estSalonScreen(nomSalon) {
    const salon = (nomSalon || "").toLowerCase();

    return (
        salon.includes("attaque") ||
        salon.includes("defense") ||
        salon.includes("défense") ||
        /(^|[-_])def($|[-_])/.test(salon) ||
        salon.includes("tempo")
    );
}

// Premier passage : récupère aussi les anciens screens encore en attente.
async function scannerHistoriqueScreens(guild) {
    const trouves = {};
    let scanComplet = true;

    await guild.channels.fetch().catch(error => {
        console.error(`Impossible de récupérer les salons de ${guild.name} :`, error);
        scanComplet = false;
    });

    const salons = [...guild.channels.cache.values()];
    const salonsVus = new Set();

    for (const salon of salons) {
        if (!estSalonScreen(salon.name)) continue;

        if (
            !salon.isTextBased?.() ||
            !salon.messages?.fetch ||
            salonsVus.has(salon.id)
        ) {
            continue;
        }

        salonsVus.add(salon.id);
        let before;

        while (true) {
            let messages;

            try {
                messages = await salon.messages.fetch({
                    limit: 100,
                    ...(before ? { before } : {})
                });
            } catch (error) {
                console.error(
                    `Historique inaccessible pour #${salon.name || salon.id} :`,
                    error
                );
                scanComplet = false;
                break;
            }

            if (messages.size === 0) break;

            for (const messageBot of messages.values()) {
                const screenId = extraireIdScreenEnAttente(messageBot);

                if (
                    !screenId ||
                    validations[screenId] ||
                    pendingScreens[screenId]
                ) {
                    continue;
                }

                const screen = await salon.messages.fetch(screenId).catch(error => {
                    // Un screen supprimé pendant le scan n'est pas ajouté.
                    if (error.code !== 10008) {
                        console.error("Impossible de récupérer un ancien screen :", error);
                        scanComplet = false;
                    }
                    return null;
                });

                if (!screen || screen.author.bot) continue;

                trouves[screenId] = {
                    guildId: guild.id,
                    channelId: salon.id,
                    userId: screen.author.id,
                    createdAt: screen.createdTimestamp,
                    botMessageId: messageBot.id
                };
            }

            if (messages.size < 100) break;

            const plusAncien = [...messages.values()].reduce((ancien, courant) =>
                courant.createdTimestamp < ancien.createdTimestamp ? courant : ancien
            );

            if (!plusAncien || plusAncien.id === before) break;
            before = plusAncien.id;
        }
    }

    return { trouves, scanComplet };
}

// Vérifie que les screens en attente existent encore sur Discord.
// Une entrée n'est supprimée que si Discord confirme "Unknown Message"
// ou "Unknown Channel". Les erreurs de permissions/réseau sont conservées.
async function chargerScreensEnAttente(guild) {
    let scanComplet = true;

    if (!pendingScreensScannedGuilds[guild.id]) {
        const resultat = await scannerHistoriqueScreens(guild);

        modifierSaison(() => {
            pendingScreens = { ...resultat.trouves, ...pendingScreens };

            if (resultat.scanComplet) {
                pendingScreensScannedGuilds[guild.id] = true;
            }
        });

        scanComplet = resultat.scanComplet;
    }

    const screensASupprimer = [];

    for (const [messageId, screen] of Object.entries(pendingScreens)) {
        if (screen.guildId !== guild.id) continue;

        let salon;

        try {
            salon = await guild.channels.fetch(screen.channelId);
        } catch (error) {
            if (error.code === 10003) {
                screensASupprimer.push(messageId);
            } else {
                console.error("Impossible de vérifier le salon du screen :", error);
                scanComplet = false;
            }
            continue;
        }

        if (!salon || !salon.isTextBased?.() || !salon.messages?.fetch) {
            scanComplet = false;
            continue;
        }

        try {
            await salon.messages.fetch(messageId);
        } catch (error) {
            if (error.code === 10008) {
                screensASupprimer.push(messageId);
            } else {
                console.error("Impossible de vérifier le message du screen :", error);
                scanComplet = false;
            }
        }
    }

    if (screensASupprimer.length > 0) {
        modifierSaison(() => {
            for (const messageId of screensASupprimer) {
                delete pendingScreens[messageId];
            }
        });

        console.log(
            `${screensASupprimer.length} screen(s) supprimé(s) de la liste d'attente.`
        );
    }

    const liste = Object.entries(pendingScreens)
        .filter(([messageId, screen]) =>
            screen.guildId === guild.id && !validations[messageId]
        )
        .sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));

    return { liste, scanComplet };
}

loadLocalSaison();

// =========================
// BACKUP MANUEL
// =========================
async function backupToGitHub() {
    if (!token) {
        throw new Error("La variable GITHUB_TOKEN est absente dans Railway.");
    }

    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`;
    let sha = null;

    try {
        const current = await axios.get(url, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/vnd.github.v3+json"
            }
        });
        sha = current.data.sha;
    } catch (error) {
        if (error.response?.status !== 404) {
            throw error;
        }
    }

    const updatedContent = Buffer.from(
        JSON.stringify(saisonSnapshot(), null, 2)
    ).toString("base64");

    await axios.put(
        url,
        {
            message: "Backup saison.json",
            content: updatedContent,
            ...(sha ? { sha } : {})
        },
        {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/vnd.github.v3+json"
            }
        }
    );
}

// =========================
// READY
// =========================
client.on("ready", () => {
    console.log(`🔥 Bot connecté : ${client.user.tag}`);

    client.guilds.cache.forEach(guild => {
        guild.members.fetch().catch(error => {
            console.error(`Impossible de charger les membres de ${guild.name} :`, error);
        });
    });
});

// =========================
// CALCUL POINTS VSX
// =========================
function calculPoints(salon, mentionsCount) {
    salon = salon.toLowerCase();

    if (salon.includes("tempo")) {
        if (salon.includes("5-10")) return tempo["5-10"];
        if (salon.includes("10-20")) return tempo["10-20"];
        if (salon.includes("20-25")) return tempo["20-25"];
        if (salon.includes("25-30")) return tempo["25-30"];
        if (salon.includes("plus-de-50")) return tempo["50+"];
        if (salon.includes("plus-de-30")) return tempo["30+"];
        return 0;
    }

    if (
        salon.includes("attaques-no-def") ||
        salon.includes("attaque-no-def")
    ) {
        return 50;
    }

    const type = salon.includes("attaque") ? "attaque" : "defense";
    const match = salon.match(/vs(\d+)/);

    if (!match) return 0;

    const ennemis = parseInt(match[1], 10);
    const allies = mentionsCount;

    if (allies < 1 || allies > 5 || ennemis < 0 || ennemis > 5) {
        return 0;
    }

    const bareme = type === "attaque" ? attaque : defense;
    return bareme[allies]?.[ennemis] ?? 0;
}

// =========================
// ANTI-SPAM SCREENS JOUEURS
// =========================
const lastScreenTime = new Map();
const SCREEN_COOLDOWN = 1000;

// =========================
// MESSAGE CREATE (screens + commandes)
// =========================
client.on(Events.MessageCreate, async message => {
    if (message.author.bot) return;

    try {
        // SCREEN
        if (message.attachments.size > 0) {
            const now = Date.now();
            const prev = lastScreenTime.get(message.author.id) || 0;

            if (now - prev < SCREEN_COOLDOWN) return;

            lastScreenTime.set(message.author.id, now);

            const salon = message.channel.name.toLowerCase();

            if (message.guild && estSalonScreen(salon)) {
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`valider_${message.id}`)
                        .setLabel("🟩 Valider")
                        .setStyle(ButtonStyle.Success),
                    new ButtonBuilder()
                        .setCustomId(`refuser_${message.id}`)
                        .setLabel("🟥 Refuser")
                        .setStyle(ButtonStyle.Danger)
                );

                const reponseBot = await message.reply({
                    content: "📌 Screen détecté — cliquez pour valider ou refuser.",
                    components: [row]
                });

                try {
                    modifierSaison(() => {
                        pendingScreens[message.id] = {
                            guildId: message.guild.id,
                            channelId: message.channel.id,
                            userId: message.author.id,
                            createdAt: message.createdTimestamp,
                            botMessageId: reponseBot.id
                        };
                    });
                } catch (error) {
                    console.error("Impossible d'enregistrer le screen en attente :", error);
                }
            }
        }

        // LADDER
        if (message.content === "!ladder") {
            if (Object.keys(saison).length === 0) {
                return message.reply("📉 Aucun point pour le moment.");
            }

            if (!message.guild) return;

            const classement = Object.entries(saison)
                .sort((a, b) => b[1] - a[1]);

            let ladder = "🏆 **Ladder de la saison**\n\n";
            const podium = ["🥇 1er", "🥈 2e", "🥉 3e"];
            let index = 0;

            for (const [id, points] of classement) {
                const member = await message.guild.members.fetch(id).catch(() => null);
                const name = member
                    ? (member.nickname || member.user.username)
                    : "Joueur inconnu";

                if (index < 3) {
                    ladder += `**${podium[index]} — ${name}** → ${points} points\n`;
                } else {
                    ladder += `**${index + 1}e — ${name}** → ${points} points\n`;
                }

                index++;
            }

            return message.reply(ladder);
        }

        // NEWSAISON
        if (message.content.startsWith("!newsaison")) {
            modifierSaison(() => {
                saison = {};
                validations = {};
            });

            return message.reply("🌟 Nouvelle saison lancée !");
        }

        // BACKUP MANUEL
        if (message.content.startsWith("!backup")) {
            await backupToGitHub();
            return message.reply("💾 Saison sauvegardée sur GitHub !");
        }

        // SCREENS DÉTECTÉS MAIS PAS ENCORE VALIDÉS / REFUSÉS
        if (message.content.trim().toLowerCase() === "!enattente") {
            if (!message.guild) return;

            const membre = message.member ||
                await message.guild.members.fetch(message.author.id).catch(() => null);

            if (
                !membre ||
                !membre.roles.cache.some(role => role.name.toLowerCase() === "chef")
            ) {
                return message.reply(
                    "⛔ Seul un chef peut consulter les screens en attente."
                );
            }

            const messageRecherche = await message.reply(
                "🔎 Recherche des screens en attente..."
            );

            const { liste, scanComplet } =
                await chargerScreensEnAttente(message.guild);

            const avertissement = scanComplet
                ? ""
                : "\n\n⚠️ Le scan ou la vérification est partiel : vérifie que le bot possède les permissions « Voir le salon » et « Lire l'historique des messages » dans tous les salons concernés, puis relance `!enattente`.";

            if (liste.length === 0) {
                return messageRecherche.edit(
                    `✅ Aucun screen détecté en attente de validation ou de refus.${avertissement}`
                );
            }

            const lignes = liste.map(([screenId, screen], index) => {
                const salon = message.guild.channels.cache.get(screen.channelId);
                const nomSalon = salon
                    ? `#${salon.name}`
                    : `salon ${screen.channelId}`;
                const joueur = screen.userId
                    ? `<@${screen.userId}>`
                    : "Joueur inconnu";
                const date = screen.createdAt
                    ? `<t:${Math.floor(screen.createdAt / 1000)}:R>`
                    : "date inconnue";
                const lien =
                    `https://discord.com/channels/${screen.guildId}/${screen.channelId}/${screenId}`;

                return `**${index + 1}.** ${joueur} — **${nomSalon}**\n└ ${date} • [Voir le screen](${lien})\n\n`;
            });

            const morceaux = [];
            let contenu = `📋 **${liste.length} screen(s) en attente**\n\n`;

            for (const ligne of lignes) {
                if (contenu.length + ligne.length > 1850) {
                    morceaux.push(contenu);
                    contenu = "";
                }

                contenu += ligne;
            }

            if (avertissement) {
                if (contenu.length + avertissement.length <= 1950) {
                    contenu += avertissement;
                } else {
                    morceaux.push(contenu);
                    contenu = avertissement.trim();
                }
            }

            if (contenu) morceaux.push(contenu);

            await messageRecherche.edit(morceaux[0]);

            for (const morceau of morceaux.slice(1)) {
                await message.channel.send(morceau);
            }

            return;
        }
    } catch (error) {
        console.error("Erreur dans MessageCreate :", error);

        if (message.channel?.send) {
            await message.reply(
                "❌ Une erreur est survenue pendant cette commande. Vérifie les logs Railway."
            ).catch(() => {});
        }
    }
});

// =========================
// BOUTONS : VALIDATION / REFUS / ANNULATION
// =========================
const lastChefValidation = new Map();
const validationQueue = new Set();

function boutonAnnulation(messageId) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`annuler_${messageId}`)
                .setLabel("↩️ Annuler la validation")
                .setStyle(ButtonStyle.Danger)
        )
    ];
}

function affichageValidation(messageId, record) {
    const total = record.pointsParJoueur * record.joueurs.length;

    if (record.statut === "validee") {
        return {
            content: `🟩 Screen validé par <@${record.chefId}> — +${record.pointsParJoueur} points chacun (total ${total})`,
            components: boutonAnnulation(messageId)
        };
    }

    if (record.statut === "annulee") {
        return {
            content: `↩️ Validation annulée par <@${record.annulePar}> — ${record.pointsParJoueur} points retirés par mention (total retiré ${total})`,
            components: []
        };
    }

    return {
        content: `🟥 Screen refusé par <@${record.chefId}>`,
        components: []
    };
}

client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isButton()) return;

    const parsed = /^(valider|refuser|annuler)_(\d+)$/.exec(interaction.customId);
    if (!parsed) return;

    if (!interaction.guild) {
        return interaction.reply({
            content: "⛔ Cette action doit être effectuée dans un serveur.",
            ephemeral: true
        });
    }

    const membre = await interaction.guild.members
        .fetch(interaction.user.id)
        .catch(() => null);

    if (
        !membre ||
        !membre.roles.cache.some(role => role.name.toLowerCase() === "chef")
    ) {
        return interaction.reply({
            content: "⛔ Seul un chef peut valider, refuser ou annuler un screen.",
            ephemeral: true
        });
    }

    const [, action, messageId] = parsed;
    const chefId = interaction.user.id;
    const last = lastChefValidation.get(chefId);
    const now = Date.now();

    if (last && now - last < 1500) {
        return interaction.reply({
            content: "⚠️ Action ignorée (trop rapide).",
            ephemeral: true
        });
    }

    lastChefValidation.set(chefId, now);

    await interaction.deferReply({ ephemeral: true });

    if (validationQueue.has(messageId)) {
        return interaction.editReply(
            "⚠️ Une action est déjà en cours sur ce screen."
        );
    }

    validationQueue.add(messageId);

    try {
        const dejaTraitee = validations[messageId];

        // ANNULER
        if (action === "annuler") {
            if (!dejaTraitee) {
                return interaction.editReply(
                    "⚠️ Validation introuvable dans la saison actuelle (ancienne validation ou ancienne saison)."
                );
            }

            if (dejaTraitee.statut === "annulee") {
                await interaction.message
                    .edit(affichageValidation(messageId, dejaTraitee))
                    .catch(err =>
                        console.error("Impossible de mettre à jour le bouton :", err)
                    );

                return interaction.editReply(
                    "ℹ️ Cette validation a déjà été annulée. Aucun point retiré."
                );
            }

            if (dejaTraitee.statut !== "validee") {
                return interaction.editReply(
                    "⚠️ Ce screen n'a pas été validé : rien à annuler."
                );
            }

            const aRetirer = new Map();

            for (const id of dejaTraitee.joueurs) {
                aRetirer.set(
                    id,
                    (aRetirer.get(id) || 0) + dejaTraitee.pointsParJoueur
                );
            }

            for (const [id, montant] of aRetirer) {
                if ((saison[id] || 0) < montant) {
                    return interaction.editReply(
                        "⚠️ Annulation bloquée : les points actuels d'un joueur ne correspondent plus à l'historique. Aucun point retiré."
                    );
                }
            }

            modifierSaison(() => {
                for (const [id, montant] of aRetirer) {
                    saison[id] -= montant;
                    if (saison[id] === 0) delete saison[id];
                }

                validations[messageId] = {
                    ...dejaTraitee,
                    statut: "annulee",
                    annulePar: chefId
                };
            });

            const miseAJour = await interaction.message
                .edit(affichageValidation(messageId, validations[messageId]))
                .then(() => true)
                .catch(err => {
                    console.error(
                        "Annulation enregistrée, mais affichage Discord non modifié :",
                        err
                    );
                    return false;
                });

            return interaction.editReply(
                miseAJour
                    ? "↩️ Validation annulée. Les points ont été retirés du classement."
                    : "↩️ Points retirés et sauvegardés, mais impossible de mettre à jour le message Discord."
            );
        }

        // VALIDER / REFUSER
        if (dejaTraitee) {
            await interaction.message
                .edit(affichageValidation(messageId, dejaTraitee))
                .catch(err =>
                    console.error("Impossible de réparer l'affichage :", err)
                );

            return interaction.editReply(
                "ℹ️ Ce screen a déjà été traité. Aucun point ajouté."
            );
        }

        const screenMessage = await interaction.channel.messages
            .fetch(messageId)
            .catch(() => null);

        if (!screenMessage) {
            return interaction.editReply("⚠️ Screen introuvable.");
        }

        if (action === "refuser") {
            modifierSaison(() => {
                validations[messageId] = {
                    statut: "refusee",
                    chefId,
                    pointsParJoueur: 0,
                    joueurs: []
                };

                delete pendingScreens[messageId];
            });

            await screenMessage.react("👎").catch(() => {});

            await interaction.message
                .edit(affichageValidation(messageId, validations[messageId]))
                .catch(err =>
                    console.error(
                        "Refus enregistré, mais affichage non modifié :",
                        err
                    )
                );

            return interaction.editReply("✖ Screen refusé.");
        }

        if (action === "valider") {
            const joueurs = [...screenMessage.content.matchAll(/<@!?(\d+)>/g)]
                .map(match => match[1]);

            if (joueurs.length === 0) {
                return interaction.editReply("⚠️ Aucun ping détecté.");
            }

            const points = calculPoints(
                screenMessage.channel.name,
                joueurs.length
            );

            if (!Number.isFinite(points) || points <= 0) {
                return interaction.editReply("⚠️ Aucun point attribué.");
            }

            modifierSaison(() => {
                for (const id of joueurs) {
                    saison[id] = (saison[id] || 0) + points;
                }

                validations[messageId] = {
                    statut: "validee",
                    chefId,
                    pointsParJoueur: points,
                    joueurs
                };

                delete pendingScreens[messageId];
            });

            await screenMessage.react("👍").catch(() => {});

            const miseAJour = await interaction.message
                .edit(affichageValidation(messageId, validations[messageId]))
                .then(() => true)
                .catch(err => {
                    console.error(
                        "Validation enregistrée, mais affichage non modifié :",
                        err
                    );
                    return false;
                });

            return interaction.editReply(
                miseAJour
                    ? "✔ Validation prise en compte. Le bouton d'annulation est disponible."
                    : "✔ Points enregistrés, mais impossible d'afficher le bouton d'annulation. Réessayez le bouton Valider pour actualiser le message sans doubler les points."
            );
        }
    } catch (error) {
        console.error("Erreur traitement screen :", error);

        return interaction.editReply(
            "❌ Erreur lors de l'action. Vérifie les logs Railway et la sauvegarde saison.json."
        );
    } finally {
        validationQueue.delete(messageId);
    }
});

// =========================
// LOGIN
// =========================
client.login(process.env.TOKEN);
