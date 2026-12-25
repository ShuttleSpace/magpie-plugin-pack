import { chatViaWebPage } from "../webai/page-driver.mjs";
import { chatgptWebAiProfile } from "../webai/profiles/chatgpt.mjs";

export async function chatViaChatgptPage({ body, model, signal }) {
  return await chatViaWebPage({ profile: chatgptWebAiProfile, body, model, signal });
}
