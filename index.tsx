/* tslint:disable */
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {GoogleGenAI, Modality, Type} from '@google/genai';
import {LitElement, css, html} from 'lit';
import {customElement, query, state} from 'lit/decorators.js';
import {unsafeHTML} from 'lit/directives/unsafe-html.js';
import {marked} from 'marked';

// Add SpeechRecognition type declaration for browser compatibility
declare global {
  interface SpeechRecognitionErrorEvent extends Event {
    readonly error: string;
  }

  interface SpeechRecognitionResult {
    readonly [index: number]: {readonly transcript: string};
  }

  interface SpeechRecognitionResultList {
    readonly [index: number]: SpeechRecognitionResult;
    readonly length: number;
  }

  interface SpeechRecognitionEvent extends Event {
    readonly results: SpeechRecognitionResultList;
  }

  interface SpeechRecognition extends EventTarget {
    interimResults: boolean;
    lang: string;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
    onresult: ((event: SpeechRecognitionEvent) => void) | null;
    stop(): void;
    start(): void;
  }

  var SpeechRecognition: {
    prototype: SpeechRecognition;
    new (): SpeechRecognition;
  };

  interface Window {
    SpeechRecognition: typeof SpeechRecognition;
    webkitSpeechRecognition: typeof SpeechRecognition;
  }
}

interface SuggestionTab {
  titulo: string;
  conteudo: string;
}

// Constants for new structured inputs
const OCCASIONS = ['Festa', 'Trabalho', 'Casual', 'Encontro', 'Casamento'];
const SKIN_TYPES = ['Oleosa', 'Seca', 'Mista', 'Normal'];
const STYLES = ['Natural', 'Glam', 'Criativo', 'Clássico', 'Romântico'];

@customElement('makeup-assistant')
export class MakeupAssistant extends LitElement {
  @state() private suggestionTabs: SuggestionTab[] = [];
  @state() private activeTabIndex = 0;
  @state() private loading: string | false = false;
  @state() private error = '';
  @state() private userPrompt =
    'Que look posso criar para a ocasião? E que tipo de bolsa pequena combinaria?';
  @state() private isListening = false;
  @state() private isRecording = false;
  @state() private videoBlobUrl: string | null = null;
  @state() private videoBlob: Blob | null = null;
  @state() private showTutorial = false;

  // State for new structured inputs
  @state() private selectedOccasion = '';
  @state() private selectedSkinType = '';
  @state() private selectedStyle = '';

  @query('video#live-video') private videoElement!: HTMLVideoElement;
  @query('#prompt-input') private promptInput!: HTMLTextAreaElement;

  private ai: GoogleGenAI;
  private recognition: SpeechRecognition | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];

  constructor() {
    super();
    this.ai = new GoogleGenAI({apiKey: process.env.API_KEY});
  }

  connectedCallback() {
    super.connectedCallback();
    this.setupSpeechRecognition();
    if (localStorage.getItem('hideBoticarioTutorial') !== 'true') {
      this.showTutorial = true;
    }
  }

  async firstUpdated() {
    await this.initCamera();
  }

  private setupSpeechRecognition() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      this.error = 'O reconhecimento de voz não é suportado neste navegador.';
      console.warn(this.error);
      return;
    }
    this.recognition = new SpeechRecognition();
    this.recognition.interimResults = false;
    this.recognition.lang = 'pt-BR';

    this.recognition.onstart = () => {
      this.isListening = true;
    };
    this.recognition.onend = () => {
      this.isListening = false;
    };
    this.recognition.onerror = (event) => {
      this.error = `Erro no reconhecimento de voz: ${event.error}`;
      this.isListening = false;
    };
    this.recognition.onresult = (event) => {
      const transcript =
        event.results[event.results.length - 1][0].transcript.trim();
      this.userPrompt = transcript;
      this.getSuggestion();
    };
  }

  private async initCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: 'user'},
        audio: true,
      });
      this.videoElement.srcObject = stream;
    } catch (e) {
      this.error =
        'Não foi possível acessar a câmera e/ou microfone. Por favor, ative as permissões.';
      console.error(e);
    }
  }

  private handleRecordClick() {
    if (this.isRecording) {
      this.mediaRecorder?.stop();
    } else {
      if (!this.videoElement.srcObject) {
        this.error = 'Stream de vídeo não está disponível.';
        return;
      }
      this.removeVideo();
      this.isRecording = true;
      this.recordedChunks = [];
      this.mediaRecorder = new MediaRecorder(
        this.videoElement.srcObject as MediaStream,
      );
      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          this.recordedChunks.push(event.data);
        }
      };
      this.mediaRecorder.onstop = this.onRecordingStop.bind(this);
      this.mediaRecorder.start();
    }
  }

  private onRecordingStop() {
    this.isRecording = false;
    const videoBlob = new Blob(this.recordedChunks, {type: 'video/webm'});
    this.videoBlobUrl = URL.createObjectURL(videoBlob);
    this.videoBlob = videoBlob;
    this.recordedChunks = [];
  }

  private removeVideo() {
    if (this.videoBlobUrl) {
      URL.revokeObjectURL(this.videoBlobUrl);
    }
    this.videoBlobUrl = null;
    this.videoBlob = null;
  }

  private handleMicClick() {
    if (!this.recognition) return;
    if (this.isListening) {
      this.recognition.stop();
    } else {
      this.recognition.start();
    }
  }

  private handlePromptChange(e: Event) {
    const target = e.target as HTMLTextAreaElement;
    this.userPrompt = target.value;
  }

  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (reader.error) {
          reject(reader.error);
        } else {
          const base64String = (reader.result as string).split(',')[1];
          resolve(base64String);
        }
      };
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(blob);
    });
  }

  private extractFrameFromVideo(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.src = URL.createObjectURL(blob);
      video.muted = true;

      video.onloadeddata = () => {
        video.currentTime = 1; // Seek to 1s to ensure a frame is loaded
      };

      video.onseeked = () => {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(video.src);
          reject(new Error('Could not get canvas context.'));
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg');
        URL.revokeObjectURL(video.src);
        resolve(dataUrl);
      };

      video.onerror = (e) => {
        URL.revokeObjectURL(video.src);
        reject(new Error(`Error loading video for frame extraction: ${e}`));
      };

      video.load(); // Start loading the video
    });
  }

  private parseDataUrl(dataUrl: string): {
    mimeType: string;
    base64Data: string;
  } {
    const match = dataUrl.match(/^data:(image\/\w+);base64,(.*)$/);
    if (!match) {
      throw new Error('Invalid image data URL format.');
    }
    return {mimeType: match[1], base64Data: match[2]};
  }

  private async generatePersonDescription(videoBlob: Blob): Promise<string> {
    const videoBase64 = await this.blobToBase64(videoBlob);
    const videoPart = {
      inlineData: {
        data: videoBase64,
        mimeType: videoBlob.type || 'video/webm',
      },
    };
    const textPart = {
      text: 'Descreva a pessoa neste vídeo em poucas palavras, focando em características que seriam úteis para um personal stylist (ex: tom de pele, cor do cabelo, estilo geral). Seja conciso e direto.',
    };

    const response = await this.ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: {parts: [videoPart, textPart]},
    });

    return response.text.trim();
  }

  private async generateStyledImageWithRetry(
    base64ImageData: string,
    mimeType: string,
    prompt: string,
  ): Promise<string | null> {
    const imagePart = {
      inlineData: {
        mimeType: mimeType,
        data: base64ImageData,
      },
    };
    const textPart = {text: prompt};

    const maxRetries = 3;
    const initialDelay = 5000; // 5 seconds

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await this.ai.models.generateContent({
          model: 'gemini-2.5-flash-image-preview',
          contents: {parts: [imagePart, textPart]},
          config: {
            responseModalities: [Modality.IMAGE, Modality.TEXT],
          },
        });

        const imagePartFromResponse =
          response.candidates?.[0]?.content?.parts?.find(
            (part) => part.inlineData,
          );

        if (imagePartFromResponse?.inlineData) {
          const {mimeType, data} = imagePartFromResponse.inlineData;
          return `data:${mimeType};base64,${data}`;
        }

        const textResponse = response.text;
        console.error('API did not return an image. Response:', textResponse);
        throw new Error(
          `The AI model responded with text instead of an image: "${
            textResponse || 'No text response received.'
          }"`,
        );
      } catch (error) {
        console.error(
          `Error generating image (Attempt ${attempt}/${maxRetries}):`,
          error,
        );
        if (attempt < maxRetries) {
          const delay = initialDelay * Math.pow(2, attempt - 1);
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }
    console.error('Failed to generate image after all retries.');
    return null; // Return null if all retries fail
  }

  async getSuggestion() {
    if (!this.userPrompt || this.loading) return;

    if (!this.videoBlob) {
      this.error = 'Por favor, grave um vídeo antes de pedir uma sugestão.';
      return;
    }

    this.suggestionTabs = [];
    this.error = '';

    try {
      this.loading = 'Analisando seu vídeo e preparando as sugestões...';

      const contextParts = [
        this.selectedOccasion ? `Ocasião: ${this.selectedOccasion}.` : '',
        this.selectedSkinType ? `Tipo de Pele: ${this.selectedSkinType}.` : '',
        this.selectedStyle ? `Estilo Desejado: ${this.selectedStyle}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const finalUserPrompt = `[CONTEXTO ADICIONAL] ${contextParts} [PERGUNTA DO USUÁRIO] ${this.userPrompt}`;

      const videoBase64 = await this.blobToBase64(this.videoBlob);
      const videoPart = {
        inlineData: {
          data: videoBase64,
          mimeType: this.videoBlob.type || 'video/webm',
        },
      };

      const textPart = {text: finalUserPrompt};

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          sugestoes: {
            type: Type.ARRAY,
            description:
              'Uma lista de sugestões, onde cada uma representa uma aba na interface.',
            items: {
              type: Type.OBJECT,
              properties: {
                titulo: {
                  type: Type.STRING,
                  description:
                    'O título da aba (ex: "Pele", "Olhos", "Barba"). Curto e direto.',
                },
                conteudo: {
                  type: Type.STRING,
                  description:
                    'O conteúdo detalhado para a aba, formatado em Markdown. Recomende produtos O Boticário destacando os nomes dos produtos usando **negrito**.',
                },
              },
              required: ['titulo', 'conteudo'],
            },
          },
        },
        required: ['sugestoes'],
      };

      // Step 1: Get initial creative suggestions
      const initialResponse = await this.ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {parts: [videoPart, textPart]},
        config: {
          responseMimeType: 'application/json',
          responseSchema: responseSchema,
          systemInstruction: `Você é uma consultora de beleza profissional e especialista em produtos d'O Boticário. Sua principal tarefa é analisar o vídeo do usuário para identificar TODOS os produtos de maquiagem que ele(a) mostrar.
- ANÁLISE PRIORITÁRIA DE PRODUTOS: Sua prioridade número 1 é identificar os produtos de maquiagem mostrados no vídeo. Baseie suas sugestões em torno desses produtos. Explique como o usuário pode usar os itens que ele(a) já possui. Se um produto mostrado não for d'O Boticário, identifique-o e sugira a alternativa mais próxima e fiel do catálogo d'O Boticário.
- CONTEXTO ADICIONAL: Leve em consideração o contexto secundário fornecido (Ocasião, Tipo de Pele, Estilo Desejado).
- SUGESTÕES COMPLETAS: Forneça sugestões detalhadas e passo a passo para a maquiagem.
- LOOK COMPLETO: Sempre inclua uma aba "Look" com sugestões de roupas e acessórios que combinem com a maquiagem.
- PRODUTOS O BOTICÁRIO: Recomende produtos específicos da marca O Boticário.
- ESTRUTURA RÍGIDA: Estruture sua resposta estritamente de acordo com o esquema JSON fornecido.
- TÍTULOS CURTOS: Mantenha os títulos das abas curtos e diretos (ex: "Pele", "Olhos", "Lábios", "Look").
- FORMATAÇÃO: O conteúdo de cada aba deve ser em Markdown. Destaque nomes de produtos com **negrito**.`,
        },
      });

      const jsonResponse = JSON.parse(initialResponse.text);
      const initialSuggestions =
        (jsonResponse.sugestoes as {titulo: string; conteudo: string}[]) || [];

      if (initialSuggestions.length === 0) {
        throw new Error('A IA não retornou sugestões válidas.');
      }

      // Step 1.5: Image Generation for "Look" tab
      const lookTab = initialSuggestions.find(
        (s) => s.titulo.toLowerCase() === 'look',
      );

      if (lookTab && this.videoBlob) {
        try {
          this.loading = 'Analisando seu estilo pessoal...';
          const [personDescription, videoFrameDataUrl] = await Promise.all([
            this.generatePersonDescription(this.videoBlob),
            this.extractFrameFromVideo(this.videoBlob),
          ]);

          this.loading =
            'Gerando looks com IA... (Isso pode levar um momento)';
          const {base64Data, mimeType} = this.parseDataUrl(videoFrameDataUrl);

          const imagePromises = [];
          for (let i = 0; i < 3; i++) {
            const prompt = `Uma pessoa com as seguintes características: ${personDescription}. Ela está vestindo este look: ${lookTab.conteudo}. A imagem deve ser um retrato de corpo inteiro, com estilo fotorealista e fundo neutro. Gere uma variação ${
              i + 1
            } de 3.`;
            imagePromises.push(
              this.generateStyledImageWithRetry(base64Data, mimeType, prompt),
            );
          }

          const imageUrls = await Promise.all(imagePromises);
          const validImageUrls = imageUrls.filter((url) => url) as string[];

          if (validImageUrls.length > 0) {
            const imagesHtml = `
              <div class="look-images-container">
                ${validImageUrls
                  .map(
                    (url) => `<img src="${url}" alt="Look gerado por IA" />`,
                  )
                  .join('')}
              </div>`;
            lookTab.conteudo = imagesHtml + lookTab.conteudo;
          }
        } catch (e) {
          console.warn(
            'Falha ao gerar imagens para o look. Exibindo apenas texto.',
            e,
          );
        }
      }

      this.loading =
        'Validando produtos sugeridos com o catálogo O Boticário...';

      // Step 2: Validate each suggestion's content using Google Search
      const validatedSuggestions = await Promise.all(
        initialSuggestions.map(async (suggestion) => {
          if (
            suggestion.titulo.toLowerCase() === 'look' ||
            !suggestion.conteudo?.trim()
          ) {
            return suggestion;
          }
          try {
            const validationPrompt = `O texto a seguir contém sugestões de produtos de maquiagem para O Boticário. Verifique cada produto destacado em negrito (ex: **Nome do Produto**). Se o nome estiver incorreto ou desatualizado, corrija-o. Se o produto não existir, substitua-o pela alternativa mais adequada d'O Boticário. Retorne APENAS o texto completo e corrigido, mantendo a formatação Markdown original (incluindo o negrito). Não adicione nenhuma introdução ou explicação. Sua resposta DEVE começar com o marcador "---START---" seguido imediatamente pelo texto corrigido. Texto para verificar: "${suggestion.conteudo}"`;

            const validationResponse = await this.ai.models.generateContent({
              model: 'gemini-2.5-flash',
              contents: validationPrompt,
              config: {
                tools: [{googleSearch: {}}],
                systemInstruction: `Você é um assistente de verificação de fatos. Sua única tarefa é corrigir uma lista de produtos dentro de um texto fornecido, usando a busca do Google para garantir que eles correspondam ao catálogo oficial d'O Boticário.`,
              },
            });

            const responseText = validationResponse.text.trim();
            const marker = '---START---';
            const markerIndex = responseText.lastIndexOf(marker);
            let correctedContent = suggestion.conteudo;

            if (markerIndex !== -1) {
              correctedContent = responseText
                .substring(markerIndex + marker.length)
                .trim();
            } else {
              console.warn(
                `Model response for "${suggestion.titulo}" did not contain the '---START---' marker. Using original content as a fallback.`,
              );
            }

            return {
              titulo: suggestion.titulo,
              conteudo: correctedContent,
            };
          } catch (validationError) {
            console.warn(
              `Falha ao validar produtos para "${suggestion.titulo}". Usando conteúdo original.`,
              validationError,
            );
            return suggestion;
          }
        }),
      );

      this.loading = 'Finalizando e renderizando sugestões...';

      // Step 3: Parse final markdown content to HTML
      const tabsWithHtml = await Promise.all(
        validatedSuggestions.map(async (tab) => {
          if (!tab.conteudo) {
            return {titulo: tab.titulo, conteudo: ''};
          }

          // The 'marked' library can handle HTML blocks mixed with markdown,
          // so we can parse the entire content directly. This handles the
          // 'Look' tab's images and the other tabs' markdown uniformly.
          const htmlContent = await marked.parse(tab.conteudo);
          return {titulo: tab.titulo, conteudo: htmlContent};
        }),
      );

      this.suggestionTabs = tabsWithHtml;
      this.activeTabIndex = 0;
    } catch (e) {
      this.error = `Erro ao gerar sugestão: ${(e as Error).message}`;
    } finally {
      this.loading = false;
    }
  }

  private openTutorial() {
    this.showTutorial = true;
  }

  private closeTutorial() {
    this.showTutorial = false;
  }

  private closeAndRememberTutorial() {
    localStorage.setItem('hideBoticarioTutorial', 'true');
    this.showTutorial = false;
  }

  static styles = css`
    :host {
      display: flex;
      width: 100vw;
      height: 100vh;
      overflow: hidden;
      background-color: #FAF8F5; /* Warmer background */
      color: #4A2E25; /* Softer, on-brand dark brown */
      font-family: 'Poppins', sans-serif;
    }

    .container {
      display: flex;
      flex: 1;
      flex-direction: row;
      gap: 24px;
      padding: 24px;
      overflow: hidden;
    }

    .mirror-panel {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-width: 300px;
      overflow-y: auto;
      min-height: 0;
      padding-right: 12px;
      scrollbar-gutter: stable;
    }
    
    .app-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0 8px 16px 8px;
      border-bottom: 1px solid #E5D9D2;
      margin-bottom: 8px;
    }

    .app-logo {
        font-family: 'Georgia', serif;
        font-size: 24px;
        font-weight: 700;
        color: #4A2E25;
        margin: 0;
    }

    .app-logo span {
        font-family: 'Poppins', sans-serif;
        font-weight: 400;
        font-size: 16px;
        color: #666;
        margin-left: 8px;
    }

    .help-button {
      background: none;
      border: none;
      border-radius: 50%;
      width: 40px;
      height: 40px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #666;
      transition: background-color 0.2s ease, color 0.2s ease;
    }

    .help-button:hover {
      background-color: #F0E9E4;
      color: #4A2E25;
    }

    .video-container {
      position: relative;
      aspect-ratio: 4 / 3;
      background-color: #E5D9D2;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
    }

    video {
      width: 100%;
      height: 100%;
      object-fit: cover;
      transform: scaleX(-1);
    }

    .video-overlay {
      position: absolute;
      bottom: 12px;
      left: 12px;
      right: 12px;
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 10px;
    }

    .video-overlay button {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      border: none;
      cursor: pointer;
      background-color: rgba(255, 255, 255, 0.8);
      backdrop-filter: blur(5px);
      color: #4A2E25;
      transition: all 0.2s ease;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    }

    .video-overlay button:hover {
      background-color: white;
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    }

    .video-overlay button.record.recording,
    .video-overlay button.mic.listening {
      background-color: #D95A82; /* Boticario Rosy Accent */
      color: white;
    }

    .remove-video-btn {
      position: absolute;
      top: 12px;
      right: 12px;
      background-color: rgba(0, 0, 0, 0.5);
      color: white;
      border: none;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background-color 0.2s;
    }

    .remove-video-btn:hover {
      background-color: rgba(0, 0, 0, 0.7);
    }

    .structured-inputs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    .structured-inputs select {
      width: 100%;
      padding: 12px;
      border-radius: 8px;
      border: 1px solid #E5D9D2;
      background-color: #FFF;
      color: #4A2E25;
      font-family: 'Poppins', sans-serif;
      font-size: 14px;
      cursor: pointer;
      appearance: none;
      background-image: url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e");
      background-position: right 0.7rem center;
      background-repeat: no-repeat;
      background-size: 1.2em 1.2em;
    }

    .structured-inputs select:focus {
      outline: none;
      border-color: #D95A82;
      box-shadow: 0 0 0 2px rgba(217, 90, 130, 0.2);
    }

    .prompt-box {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .prompt-box textarea {
      width: 100%;
      min-height: 80px;
      padding: 12px;
      border-radius: 8px;
      border: 1px solid #E5D9D2;
      background-color: #FFF;
      color: #4A2E25;
      font-family: 'Poppins', sans-serif;
      font-size: 14px;
      resize: vertical;
    }

    .prompt-box textarea:focus {
      outline: none;
      border-color: #D95A82;
      box-shadow: 0 0 0 2px rgba(217, 90, 130, 0.2);
    }
    
    .submit-button {
      padding: 14px 20px;
      border-radius: 8px;
      border: none;
      background-color: #D95A82;
      color: white;
      font-family: 'Poppins', sans-serif;
      font-size: 16px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.2s ease;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    }

    .submit-button:hover:not(:disabled) {
      background-color: #C24A70;
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    }

    .submit-button:disabled {
      background-color: #E5D9D2;
      cursor: not-allowed;
    }

    .suggestion-panel {
      flex: 1;
      display: flex;
      flex-direction: column;
      border-radius: 16px;
      background-color: #FFFFFF;
      box-shadow: 0 4px 25px rgba(0, 0, 0, 0.08);
      overflow: hidden;
      min-height: 0; /* Important for flexbox scrolling */
    }

    .placeholder {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      height: 100%;
      padding: 24px;
      gap: 16px;
      color: #B0A199;
    }

    .placeholder svg {
      width: 64px;
      height: 64px;
    }
    
    .placeholder h3 {
      font-size: 18px;
      font-weight: 500;
      color: #4A2E25;
      margin: 0;
    }

    .placeholder p {
      max-width: 300px;
      margin: 0;
      line-height: 1.5;
    }

    .error-message {
      color: #b91c1c;
      background-color: #fee2e2;
      border: 1px solid #fecaca;
      border-radius: 8px;
      padding: 12px;
      font-size: 14px;
    }

    .loading-overlay {
      position: absolute;
      inset: 0;
      background-color: rgba(255, 255, 255, 0.8);
      backdrop-filter: blur(4px);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      z-index: 10;
      padding: 20px;
      text-align: center;
    }
    
    .loading-spinner {
      border: 4px solid #f3f3f3;
      border-top: 4px solid #D95A82;
      border-radius: 50%;
      width: 40px;
      height: 40px;
      animation: spin 1s linear infinite;
      margin-bottom: 16px;
    }

    .loading-message {
        color: #4A2E25;
        font-weight: 500;
    }

    @keyframes spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    
    .tabs-container {
      display: flex;
      border-bottom: 1px solid #E5D9D2;
      padding: 0 24px;
    }

    .tab {
      padding: 14px 16px;
      cursor: pointer;
      border-bottom: 2px solid transparent;
      color: #6D5B54;
      font-weight: 500;
      transition: all 0.2s ease;
    }

    .tab:hover {
      color: #4A2E25;
    }

    .tab.active {
      color: #D95A82;
      border-bottom-color: #D95A82;
    }

    .suggestion-content {
      padding: 24px;
      overflow-y: auto;
      flex-grow: 1; /* Makes sure it takes the available space */
    }
    
    .suggestion-content h1,
    .suggestion-content h2,
    .suggestion-content h3 {
        color: #4A2E25;
        margin-top: 1.5em;
        margin-bottom: 0.8em;
    }

    .suggestion-content p {
        line-height: 1.7;
        margin-bottom: 1em;
    }
    
    .suggestion-content ul,
    .suggestion-content ol {
        padding-left: 20px;
    }
    
    .suggestion-content li {
        margin-bottom: 0.8em;
        line-height: 1.6;
    }

    .suggestion-content strong {
        color: #4A2E25;
        font-weight: 600;
    }

    .suggestion-content a {
        color: #D95A82;
        text-decoration: none;
        font-weight: 500;
    }

    .suggestion-content a:hover {
        text-decoration: underline;
    }

    .look-images-container {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }

    .look-images-container img {
      width: 100%;
      height: auto;
      aspect-ratio: 3 / 4;
      object-fit: cover;
      border-radius: 12px;
      box-shadow: 0 4px 15px rgba(0,0,0,0.1);
    }
    
    /* Tutorial Modal */
    .tutorial-overlay {
      position: fixed;
      inset: 0;
      background-color: rgba(0, 0, 0, 0.6);
      backdrop-filter: blur(5px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 100;
    }

    .tutorial-modal {
      background-color: white;
      border-radius: 16px;
      padding: 32px;
      max-width: 500px;
      width: 90%;
      box-shadow: 0 10px 30px rgba(0,0,0,0.2);
      text-align: center;
    }

    .tutorial-modal h2 {
      color: #4A2E25;
      font-size: 24px;
      margin-top: 0;
      margin-bottom: 16px;
    }

    .tutorial-modal p {
      color: #6D5B54;
      line-height: 1.6;
      margin-bottom: 24px;
    }

    .tutorial-buttons {
      display: flex;
      gap: 12px;
      justify-content: center;
    }

    .tutorial-buttons button {
      padding: 12px 24px;
      border-radius: 8px;
      border: none;
      font-size: 16px;
      cursor: pointer;
      transition: background-color 0.2s;
    }

    .btn-primary {
      background-color: #D95A82;
      color: white;
    }
    .btn-primary:hover {
      background-color: #C24A70;
    }
    
    .btn-secondary {
      background-color: #F0E9E4;
      color: #4A2E25;
    }
    .btn-secondary:hover {
      background-color: #E5D9D2;
    }


    /* Custom Scrollbar */
    ::-webkit-scrollbar {
      width: 8px;
    }
    ::-webkit-scrollbar-track {
      background: #FAF8F5;
      border-radius: 4px;
    }
    ::-webkit-scrollbar-thumb {
      background: #E5D9D2;
      border-radius: 4px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: #D9C9BE;
    }

    /* Responsive adjustments */
    @media (max-width: 900px) {
      .container {
        flex-direction: column;
        padding: 16px;
        gap: 16px;
        height: 100%;
        overflow-y: auto;
      }
      .mirror-panel, .suggestion-panel {
        overflow-y: visible; /* Let the main container scroll */
        min-height: auto;
        padding-right: 0;
      }
      .suggestion-panel {
        max-height: 80vh; /* Give it a max height on small screens */
      }
    }
  `;

  render() {
    return html`
      <div class="container">
        <div class="mirror-panel">
          <div class="app-header">
            <h1 class="app-logo">O Boticário <span>Espelho Mágico</span></h1>
            <button class="help-button" @click=${this.openTutorial} aria-label="Mostrar tutorial">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
            </button>
          </div>

          <div class="video-container">
            ${this.loading
              ? html`
                  <div class="loading-overlay">
                    <div class="loading-spinner"></div>
                    <p class="loading-message">${this.loading}</p>
                  </div>
                `
              : ''}
            <video
              id="live-video"
              autoplay
              playsinline
              muted
              .srcObject=${null}
              .src=${this.videoBlobUrl ?? ''}
              .controls=${!!this.videoBlobUrl}
            ></video>
            ${!this.videoBlobUrl
              ? html`
                  <div class="video-overlay">
                    <button
                      class="record ${this.isRecording ? 'recording' : ''}"
                      @click=${this.handleRecordClick}
                      aria-label=${this.isRecording
                        ? 'Parar gravação'
                        : 'Iniciar gravação'}
                    >
                    ${
                      this.isRecording
                        ? html`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg>`
                        : html`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10"></circle></svg>`
                    }
                    </button>
                    <button
                      class="mic ${this.isListening ? 'listening' : ''}"
                      @click=${this.handleMicClick}
                      aria-label=${this.isListening
                        ? 'Parar de ouvir'
                        : 'Ouvir pergunta'}
                    >
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="22"></line></svg>
                    </button>
                  </div>
                `
              : html`
                  <button class="remove-video-btn" @click=${this.removeVideo} aria-label="Remover vídeo">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                  </button>
                `}
          </div>

          <div class="structured-inputs">
            <select @change=${(e: Event) =>
              (this.selectedOccasion = (e.target as HTMLSelectElement).value)}>
              <option value="">Para qual ocasião?</option>
              ${OCCASIONS.map(
                (o) => html`<option value=${o}>${o}</option>`,
              )}
            </select>
            <select @change=${(e: Event) =>
              (this.selectedSkinType = (e.target as HTMLSelectElement).value)}>
              <option value="">Seu tipo de pele?</option>
              ${SKIN_TYPES.map(
                (s) => html`<option value=${s}>${s}</option>`,
              )}
            </select>
            <select @change=${(e: Event) =>
              (this.selectedStyle = (e.target as HTMLSelectElement).value)}>
              <option value="">Qual seu estilo?</option>
              ${STYLES.map((s) => html`<option value=${s}>${s}</option>`)}
            </select>
          </div>


          <div class="prompt-box">
            <textarea
              id="prompt-input"
              .value=${this.userPrompt}
              @input=${this.handlePromptChange}
              placeholder="Digite sua pergunta ou use o microfone..."
            ></textarea>
            <button
              class="submit-button"
              @click=${this.getSuggestion}
              .disabled=${!this.userPrompt || !!this.loading}
            >
              Obter Sugestão
            </button>
          </div>
          ${this.error ? html`<p class="error-message">${this.error}</p>` : ''}
        </div>
        <div class="suggestion-panel">
          ${
            this.suggestionTabs.length === 0
              ? html`
                  <div class="placeholder">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path><path d="M12 8L12 12"></path><path d="M10 10L12 12"></path><path d="M12 12L14 10"></path><path d="M10 14L12 12"></path><path d="M12 12L14 14"></path></svg>
                    <h3>Seu Espelho Mágico</h3>
                    <p>
                      Grave um vídeo, faça sua pergunta e receba dicas de beleza
                      personalizadas da nossa IA.
                    </p>
                  </div>
                `
              : html`
                  <div class="tabs-container">
                    ${this.suggestionTabs.map(
                      (tab, index) => html`
                        <div
                          class="tab ${this.activeTabIndex === index
                            ? 'active'
                            : ''}"
                          @click=${() => (this.activeTabIndex = index)}
                        >
                          ${tab.titulo}
                        </div>
                      `,
                    )}
                  </div>
                  <div class="suggestion-content">
                    ${unsafeHTML(
                      this.suggestionTabs[this.activeTabIndex].conteudo,
                    )}
                  </div>
                `
          }
        </div>
      </div>
      ${
        this.showTutorial
          ? html`
              <div
                class="tutorial-overlay"
                @click=${(e: Event) => {
                  if (
                    (e.target as HTMLElement).classList.contains(
                      'tutorial-overlay',
                    )
                  ) {
                    this.closeTutorial();
                  }
                }}
              >
                <div class="tutorial-modal">
                  <h2>Como usar o Espelho Mágico</h2>
                  <p>
                    <strong>1. Grave um vídeo:</strong> Mostre seu rosto e os produtos que deseja usar.<br>
                    <strong>2. Faça uma pergunta:</strong> Use o microfone ou digite para pedir uma sugestão.<br>
                    <strong>3. Receba a magia:</strong> Explore as abas com dicas de produtos e um look completo gerado por IA!
                  </p>
                  <div class="tutorial-buttons">
                    <button class="btn-secondary" @click=${
                      this.closeAndRememberTutorial
                    }>Não mostrar novamente</button>
                    <button class="btn-primary" @click=${
                      this.closeTutorial
                    }>Entendi!</button>
                  </div>
                </div>
              </div>
            `
          : ''
      }
    `;
  }
}
