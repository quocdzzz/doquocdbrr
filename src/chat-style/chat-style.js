import { MultiMsgStyle, MessageStyle, MessageType } from "../api-zalo/index.js";
import { getLocalImageInfo, uploadFile } from "../utils/util.js";

function normalizeActorId(value) {
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value <= 0)) return "";
  if (!["string", "number", "bigint"].includes(typeof value)) return "";
  const id = String(value).trim();
  return /^[1-9]\d*$/.test(id) ? id : "";
}

export const COLOR_RED = "db342e";
export const COLOR_YELLOW = "f7b503";
export const COLOR_GREEN = "15a85f";
export const SIZE_18 = "18";
export const SIZE_14 = "10";
export const SIZE_16 = "14";
export const IS_BOLD = true;

// The red bold header line of every styled message: "nameServer" in config.json.
export function getNameServer(api) {
  return String(api?.botConfig?.nameServer || "Bot");
}

function notificationAuthor(message, alwaysPrintName = false) {
  const senderId = normalizeActorId(message?.data?.uidFrom);
  const senderName = typeof message?.data?.dName === "string" && message.data.dName.trim()
    ? message.data.dName : "Người dùng";
  const isGroup = message?.type === MessageType.GroupMessage;
  // These helpers print the sender's name only in groups. A private response
  // starts with the server name, so a mention at position 0 would tag wrong text.
  const mentions = (isGroup || alwaysPrintName) && senderId ? [{ pos: 0, uid: senderId, len: senderName.length }] : [];
  return { senderName, isGroup, mentions };
}

export async function sendMessageInsufficientAuthority(api, message, caption, hasState = true) {
  try {
    const { senderName, isGroup, mentions } = notificationAuthor(message);
    const threadId = message.threadId;
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([
      MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD),
    ]);

    let msg = `${isGroup ? senderName + "\n" : ""}${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        quote: message,
        mentions,
        ttl: 180000,
        style: style,
        linkOn: false,
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageQuery(api, message, caption, hasState = true) {
  try {
    const { senderName, isGroup, mentions } = notificationAuthor(message);
    const threadId = message.threadId;
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([
      MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD),
    ]);

    let msg = `${isGroup ? senderName + "\n" : ""}${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        quote: message,
        mentions,
        ttl: 180000,
        style: style,
        linkOn: false,
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageWarning(api, message, caption, hasState = true, ttl, includeNameServer = true) {
  try {
    const { senderName, isGroup, mentions } = notificationAuthor(message);
    const threadId = message.threadId;
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([
      MessageStyle(
        includeNameServer ? (isGroup ? senderName.length + 1 : 0) : 0,
        includeNameServer ? nameServer.length : (isGroup ? senderName.length : 0),
        COLOR_RED,
        SIZE_18,
        IS_BOLD
      ),
    ]);

    let msg = `${isGroup ? senderName + "\n" : ""}${includeNameServer ? nameServer + "\n" : ""}${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        quote: message,
        mentions,
        ttl: ttl || 180000,
        style: style,
        linkOn: false,
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageComplete(api, message, caption, hasState = true, ttl = 180000) {
  try {
    const { senderName, isGroup, mentions } = notificationAuthor(message);
    const threadId = message.threadId;
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([
      MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD),
    ]);

    let msg = `${isGroup ? senderName + "\n" : ""}${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        quote: message,
        mentions,
        ttl,
        style: style,
        linkOn: false,
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageFailed(api, message, caption, hasState = true, ttl = 180000) {
  try {
    const { senderName, isGroup, mentions } = notificationAuthor(message);
    const threadId = message.threadId;
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([
      MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD),
    ]);

    let msg = `${isGroup ? senderName + "\n" : ""}${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        quote: message,
        mentions,
        ttl: ttl,
        style: style,
        linkOn: false,
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageStateQuote(api, message, caption, state, ttl = 0, onState = true, includeNameServer = true) {
  try {
    const { senderName, mentions } = notificationAuthor(message, true);
    const threadId = message.threadId;
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([
      MessageStyle(
        includeNameServer ? senderName.length + 1 : 0,
        includeNameServer ? nameServer.length : senderName.length,
        COLOR_RED,
        SIZE_18,
        IS_BOLD
      ),
    ]);
    let msg = `${senderName}\n${includeNameServer ? nameServer + "\n" : ""}${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        quote: message,
        mentions,
        style: style,
        ttl: ttl,
        linkOn: false,
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageStateNotQuote(api, message, caption, state, ttl = 0, onState = true) {
  try {
    const { senderName, mentions } = notificationAuthor(message, true);
    const threadId = message.threadId;
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([MessageStyle(senderName.length + 1, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD)]);
    let msg = `${senderName}\n${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        mentions,
        style: style,
        ttl: ttl,
        linkOn: false,
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageState(api, threadId, caption, state, ttl = 0) {
  try {
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([MessageStyle(0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD)]);
    let msg = `${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        style: style,
        ttl: ttl,
        linkOn: false,
      },
      threadId,
      MessageType.GroupMessage
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageStatePrivate(api, threadId, caption, state, ttl = 0) {
  try {
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([MessageStyle(0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD)]);
    let msg = `${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        style: style,
        ttl: ttl,
        linkOn: false,
      },
      threadId,
      MessageType.DirectMessage
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageResultRequest(
  api,
  type = MessageType.GroupMessage,
  threadId,
  caption,
  state,
  ttl = 0,
  onState = true,
  throwOnError = false,
  mentions = []
) {
  try {
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([MessageStyle(0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD)]);
    let msg = `${nameServer}` + `\n${caption}`;
    return await api.sendMessage(
      {
        msg: msg,
        // Mention positions are given relative to the caption, below the server-name line.
        mentions: mentions.map((m) => ({ ...m, pos: m.pos + nameServer.length + 1 })),
        style: style,
        ttl: ttl,
        linkOn: false,
      },
      threadId,
      type
    );
  } catch (error) {
    if (throwOnError) throw error;
    console.log(error);
  }
}

export async function sendMessageFromSQL(api, message, result, hasState = true, ttl = 0) {
  try {
    const threadId = message.threadId;
    const { senderName, isGroup, mentions } = notificationAuthor(message);
    const nameServer = getNameServer(api);

    const style = MultiMsgStyle([
      MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD),
    ]);

    let msg = `${isGroup ? senderName + "\n" : ""}${nameServer}` + `\n${result.message}`;
    return await api.sendMessage(
      {
        msg: msg,
        mentions,
        style: style,
        quote: message,
        linkOn: false,
        ttl: ttl,
        cleanMediaSource: "minigame",
      },
      threadId,
      message.type
    );
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageImageNotQuote(
  api,
  result,
  threadId,
  waitingImagePath,
  ttl = 0,
  isUseProphylactic = false,
  includeServerName = false,
  type = MessageType.GroupMessage
) {
  const nameServer = getNameServer(api);
  const prefix = includeServerName ? `${nameServer}\n` : "";
  const style = includeServerName
    ? MultiMsgStyle([MessageStyle(0, nameServer.length, COLOR_RED, SIZE_18, IS_BOLD)])
    : undefined;
  const mentions = result.mentions
    ? result.mentions.map((mention) => ({ ...mention, pos: mention.pos + prefix.length }))
    : result.mentions;
  try {
    return await api.sendMessage(
      {
        msg: prefix + result.message,
        attachments: [waitingImagePath],
        isUseProphylactic: isUseProphylactic,
        ttl: ttl,
        style: style,
        linkOn: false,
        mentions,
        cleanMediaSource: "minigame",
        onTiming: result.onTiming,
      },
      threadId,
      type
    );
  } catch (error) {
    throw error;
  }
}

export async function sendMessageFromSQLImage(api, message, result, hasState = true, waitingImagePath, throwOnError = false) {
  try {
    const threadId = message.threadId;
    const senderId = message.data.uidFrom;
    const senderName = message.data.dName;
    const isGroup = message.type === MessageType.GroupMessage;

    const style = MultiMsgStyle([
      MessageStyle(isGroup ? senderName.length + 1 : 0, result.message.length, null, SIZE_18, IS_BOLD),
    ]);

    let msg = `${isGroup ? senderName + "\n" : ""}${result.message}`;
    return await api.sendMessage(
      {
        msg: msg,
        mentions: [{ pos: 0, uid: senderId, len: senderName.length }],
        attachments: waitingImagePath ? [waitingImagePath] : [],
        style: style,
        linkOn: false,
        cleanMediaSource: "minigame",
      },
      threadId,
      message.type
    );
  } catch (error) {
    if (throwOnError) throw error;
    console.log(error);
  }
}

export async function sendMessageWarningRequest(api, message, objectData, ttl = 0, includeNameServer = true) {
  const threadId = message.threadId;
  const senderId = message.data.uidFrom;
  const senderName = message.data.dName;
  const isGroup = message.type === MessageType.GroupMessage;
  const nameServer = getNameServer(api);

  const style = includeNameServer
    ? MultiMsgStyle([
        MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_16, IS_BOLD),
        MessageStyle(
          isGroup ? senderName.length + 1 + nameServer.length + 1 : nameServer.length + 1,
          objectData.caption.length,
          COLOR_RED,
          SIZE_16,
          IS_BOLD
        ),
      ])
    : MultiMsgStyle([
        MessageStyle(0, isGroup ? senderName.length : 0, COLOR_RED, SIZE_16, IS_BOLD),
        MessageStyle(isGroup ? senderName.length + 1 : 0, objectData.caption.length, COLOR_RED, SIZE_16, IS_BOLD),
      ]);
  let msg = `${isGroup ? senderName + "\n" : ""}${includeNameServer ? nameServer + "\n" : ""}${objectData.caption}`;

  return await api.sendMessage(
    {
      msg: msg,
      mentions: [{ pos: 0, uid: senderId, len: senderName.length }],
      attachments: objectData.imagePath ? [objectData.imagePath] : [],
      style,
      ttl,
      cleanMediaSource: "minigame",
      linkOn: false,
    },
    threadId,
    message.type
  );
}

export async function deleteSentMessage(api, message, sentResult) {
  try {
    const sentItem = sentResult?.message || sentResult?.attachment?.[0];
    const msgId = sentItem?.msgId;
    if (!msgId) return;

    const botId = api.getBotId();
    const threadId = message.threadId;

    // The full bot looked up a message cache here; this build reads the IDs from the send result.
    const cached = null;
    const cliMsgId = cached?.cliMsgId || sentItem?.cliMsgId || sentItem?.clientId;
    if (!cliMsgId) return;

    const msgDel = {
      type: cached?.type || message.type,
      threadId: cached?.threadId || threadId,
      data: {
        cliMsgId,
        msgId,
        uidFrom: cached?.uidFrom || botId,
      },
    };

    try {
      await api.deleteMessage(msgDel, false);
    } catch (deleteErr) {
      try {
        await api.undoMessage({
          type: msgDel.type,
          threadId: msgDel.threadId,
          data: {
            quote: { globalMsgId: msgId, cliMsgId },
          },
        });
      } catch (undoErr) {
        console.log(undoErr);
      }
    }
  } catch (error) {
    console.log(error);
  }
}

export async function sendMessageProcessingRequest(api, message, objectData, ttl = 0) {
  const threadId = message.threadId;
  const senderId = message.data.uidFrom;
  const senderName = message.data.dName;
  const isGroup = message.type === MessageType.GroupMessage;
  const nameServer = getNameServer(api);

  const style = MultiMsgStyle([
    MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_16, IS_BOLD),
    MessageStyle(
      isGroup ? senderName.length + 1 + nameServer.length + 1 : nameServer.length + 1,
      objectData.caption.length,
      COLOR_YELLOW,
      SIZE_16,
      IS_BOLD
    ),
  ]);
  let msg = `${isGroup ? senderName + "\n" : ""}${nameServer}\n${objectData.caption}`;

  return await api.sendMessage(
    {
      msg: msg,
      mentions: [{ pos: 0, uid: senderId, len: senderName.length }],
      attachments: objectData.imagePath ? [objectData.imagePath] : [],
      style,
      ttl,
      cleanMediaSource: "minigame",
      linkOn: false,
    },
    threadId,
    message.type
  );
}

export async function sendMessageCompleteRequest(api, message, objectData, ttl = 0, includeNameServer = true) {
  const threadId = message.threadId;
  const senderId = message.data.uidFrom;
  const senderName = message.data.dName || "";
  const isGroup = message.type === MessageType.GroupMessage;
  const nameServer = includeNameServer ? getNameServer(api) : "";

  let msg = `${isGroup ? senderName + "\n" : ""}${includeNameServer ? nameServer + "\n" : ""}${objectData.caption}`;
  const prefixLength = msg.length - objectData.caption.length;
  const style = MultiMsgStyle([
    ...(includeNameServer
      ? [MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_14, IS_BOLD)]
      : isGroup && senderName
        ? [MessageStyle(0, senderName.length, COLOR_RED, SIZE_14, IS_BOLD)]
        : []),
    MessageStyle(prefixLength, objectData.caption.length, COLOR_GREEN, SIZE_14, IS_BOLD),
  ]);
  const mentions = [
    ...(isGroup && senderName ? [{ pos: 0, uid: senderId, len: senderName.length }] : []),
    ...(objectData.mentions || []).map(mention => ({ ...mention, pos: mention.pos + prefixLength })),
  ];

  return await api.sendMessage(
    {
      msg: msg,
      mentions,
      attachments: objectData.imagePath ? [objectData.imagePath] : [],
      style,
      ttl,
      cleanMediaSource: "minigame",
      linkOn: false,
    },
    threadId,
    message.type
  );
}

const MAX_CHUNK_LENGTH = 1800;
export async function sendReplyInChunks(api, message, replyText, TIME_TO_LIVE) {
  const chunks = [];
  let currentIndex = 0;

  while (currentIndex < replyText.length) {
    let endIndex = currentIndex + MAX_CHUNK_LENGTH;

    if (endIndex < replyText.length && replyText[endIndex] !== " ") {
      endIndex = replyText.lastIndexOf(" ", endIndex);

      if (endIndex <= currentIndex) {
        endIndex = replyText.indexOf(" ", currentIndex + MAX_CHUNK_LENGTH);
        if (endIndex === -1) {
          endIndex = replyText.length;
        }
      }
    }

    if (endIndex > replyText.length) {
      endIndex = replyText.length;
    }

    chunks.push(replyText.slice(currentIndex, endIndex));
    currentIndex = endIndex + 1;
  }

  for (let chunk of chunks) {
    await sendMessageStateQuote(api, message, chunk, true, TIME_TO_LIVE, false);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export async function sendMessageInChunks(api, message, replyText, TIME_TO_LIVE) {
  const chunks = [];
  let currentIndex = 0;

  while (currentIndex < replyText.length) {
    let endIndex = currentIndex + MAX_CHUNK_LENGTH;

    if (endIndex < replyText.length && replyText[endIndex] !== " ") {
      endIndex = replyText.lastIndexOf(" ", endIndex);

      if (endIndex <= currentIndex) {
        endIndex = replyText.indexOf(" ", currentIndex + MAX_CHUNK_LENGTH);
        if (endIndex === -1) {
          endIndex = replyText.length;
        }
      }
    }

    if (endIndex > replyText.length) {
      endIndex = replyText.length;
    }

    chunks.push(replyText.slice(currentIndex, endIndex));
    currentIndex = endIndex + 1;
  }

  for (let chunk of chunks) {
    await sendMessageStateNotQuote(api, message, chunk, true, TIME_TO_LIVE, false);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export async function sendMessageTag(api, message, objectData, ttl = 0) {
  const threadId = message.threadId;
  const senderId = message.data.uidFrom;
  const senderName = message.data.dName;
  const isGroup = message.type === MessageType.GroupMessage;
  const nameServer = getNameServer(api);

  const style = MultiMsgStyle([
    MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_16, IS_BOLD),
    MessageStyle(
      isGroup ? senderName.length + 1 + nameServer.length + 1 : nameServer.length + 1,
      objectData.caption.length,
      COLOR_GREEN,
      SIZE_16,
      IS_BOLD
    ),
  ]);

  // Tạo prefix string
  let temp = `${isGroup ? senderName + "\n" : ""}${nameServer}\n`;
  let msg = temp + `${objectData.caption}`;

  // Điều chỉnh vị trí mentions
  if (objectData.mentions && Array.isArray(objectData.mentions)) {
    objectData.mentions = objectData.mentions.map((mention) => ({
      ...mention,
      pos: mention.pos + temp.length,
    }));
  }

  return await api.sendMessage(
    {
      msg: msg,
      mentions: [{ pos: 0, uid: senderId, len: senderName.length }, ...(objectData.mentions || [])],
      attachments: objectData.imagePath ? [objectData.imagePath] : [],
      style,
      ttl,
      cleanMediaSource: "minigame",
      linkOn: false,
    },
    threadId,
    message.type
  );
}

export async function sendMessageNameServer(api, message, objectData, ttl = 0) {
  const threadId = message.threadId;
  const senderId = message.data.uidFrom;
  const senderName = message.data.dName;
  const isGroup = message.type === MessageType.GroupMessage;
  const nameServer = getNameServer(api);

  const prefix = `${isGroup ? senderName + "\n" : ""}${nameServer}\n`;
  let msg = prefix + `${objectData.caption}`;

  const style = MultiMsgStyle([
    MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_16, IS_BOLD),
    ...(objectData.styleItems || [
      MessageStyle(prefix.length, objectData.caption.length, null, SIZE_16, IS_BOLD),
    ]),
  ]);

  const mentions = [
    { pos: 0, uid: senderId, len: senderName.length },
    ...(objectData.mentions?.map((mention) => ({ ...mention, pos: mention.pos + prefix.length })) || []),
  ];

  return await api.sendMessage(
    {
      msg: msg,
      mentions,
      attachments: objectData.imagePath ? [objectData.imagePath] : [],
      style,
      quote: objectData.quote !== false ? message : undefined,
      ttl,
      cleanMediaSource: "minigame",
      linkOn: false,
    },
    threadId,
    message.type
  );
}

export async function sendMessageImageTag(api, message, objectData, ttl = 0) {
  const senderId = message.data.uidFrom;
  const senderName = message.data.dName;
  const isGroup = message.type === MessageType.GroupMessage;
  const nameServer = getNameServer(api);

  if (!objectData.imagePath) {
    console.error("Chưa cung cấp hình ảnh");
    return;
  }

  let imageData = null;
  try {
    const tempFile = await uploadFile(objectData.imagePath);
    if (!tempFile) throw new Error("DQT upload failed");
    const dataImage = await getLocalImageInfo(objectData.imagePath);
    if (dataImage.totalSize > 1024) {
      imageData = {
        url: tempFile,
        width: dataImage.width,
        height: dataImage.height,
      };
    }
  } catch (error) {
    console.error("Lỗi khi xử lý ảnh:", error);
  }

  const style = MultiMsgStyle([
    MessageStyle(isGroup ? senderName.length + 1 : 0, nameServer.length, COLOR_RED, SIZE_16, IS_BOLD),
    MessageStyle(
      isGroup ? senderName.length + 1 + nameServer.length + 1 : nameServer.length + 1,
      objectData.caption.length,
      COLOR_GREEN,
      SIZE_16,
      IS_BOLD
    ),
  ]);
  let msg = `${isGroup ? senderName + "\n" : ""}${nameServer}\n`;

  const mentions = [
    { pos: 0, uid: senderId, len: senderName.length, type: 0 },
    ...(objectData.mentions?.map((mention) => ({ ...mention, pos: mention.pos + msg.length, type: 0 })) || []),
  ];

  msg += `${objectData.caption}`;

  const newMessage = {
    ...message,
    mentions: mentions,
    cleanMediaSource: "minigame",
  };

  return await api.sendImage(imageData, newMessage, msg, ttl);
}

// mentions are relative to result.message. Set mentionSender: false for announcements.
export async function sendMessageFromSQLBold14(api, message, result, hasState = true, ttl = 0) {
  try {
    const threadId = message.threadId;
    const senderId = message.data?.uidFrom;
    const senderName = String(message.data?.dName || "");
    const isGroup = message.type === MessageType.GroupMessage;
    const nameServer = getNameServer(api);
    const contentOnly = result.contentOnly === true;
    const includeNameServer = !contentOnly && result.includeNameServer !== false;
    const noQuote = result.noQuote === true;
    const mentionSender = isGroup && !contentOnly && Boolean(senderId && senderName)
      && (result.mentionSender ?? (result.hideHeader !== true));
    const serverPrefix = includeNameServer ? `${nameServer}\n` : "";
    const senderPrefix = mentionSender ? `${senderName}\n` : "";
    const prefix = serverPrefix + senderPrefix;
    const mentions = isGroup ? [
      ...(mentionSender ? [{ pos: serverPrefix.length, uid: senderId, len: senderName.length }] : []),
      ...(result.mentions || []).map(mention => ({ ...mention, pos: mention.pos + prefix.length })),
    ] : [];

    let msg = prefix + String(result.message ?? "");

    // Server first: bold at the default size. The tag uses the client's normal
    // appearance; only the content below it is bold at size 14.
    const styleItems = [];
    if (includeNameServer) styleItems.push(MessageStyle(0, nameServer.length, COLOR_RED, null, IS_BOLD));
    styleItems.push(MessageStyle(prefix.length, msg.length - prefix.length, null, SIZE_14, IS_BOLD));
    if (result.textColor) styleItems.push(MessageStyle(prefix.length, String(result.message ?? "").length, result.textColor, SIZE_14, IS_BOLD));
    const style = result.style || MultiMsgStyle(styleItems);

    return await api.sendMessage(
      {
        msg,
        mentions,
        style,
        ...(result.attachments ? { attachments: result.attachments } : {}),
        ...(result.isUseProphylactic !== undefined ? { isUseProphylactic: result.isUseProphylactic } : {}),
        quote: noQuote ? undefined : message,
        linkOn: false,
        ttl,
        cleanMediaSource: "minigame",
      },
      threadId,
      message.type
    );
  } catch (error) {
    if (result.throwOnError) throw error;
    console.log(error);
  }
}
