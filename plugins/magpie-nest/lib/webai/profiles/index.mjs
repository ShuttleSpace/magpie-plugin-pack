import { chatgptWebAiProfile } from "./chatgpt.mjs";
import { deepseekWebAiProfile } from "./deepseek-web.mjs";

export { chatgptWebAiProfile, deepseekWebAiProfile };

export const WEB_AI_PROFILES = Object.freeze({
  chatgpt: chatgptWebAiProfile,
  "deepseek-web": deepseekWebAiProfile,
});
