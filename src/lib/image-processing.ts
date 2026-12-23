/**
 * 面部图像预处理工具
 * 用于 AI 面部分析前的图像处理
 * 移植自原项目 image-processing.ts
 */

/** 预处理配置 */
export interface PreprocessOptions {
    /** 目标尺寸（正方形边长） */
    targetSize?: number;
    /** JPEG 质量 (0-1) */
    quality?: number;
    /** 最大文件大小（字节） */
    maxFileSize?: number;
}

/** 预处理结果 */
export interface PreprocessResult {
    /** 处理后的 Base64 图像数据 */
    imageData: string;
    /** 原始图像尺寸 */
    originalSize: { width: number; height: number };
    /** 处理后图像尺寸 */
    processedSize: { width: number; height: number };
    /** 处理后文件大小（字节） */
    fileSize: number;
}

/**
 * 默认预处理配置
 * 优化：提高分辨率以提升 AI 识别率，降低质量以控制体积
 */
const DEFAULT_OPTIONS: Required<PreprocessOptions> = {
    targetSize: 1024, // 提升至 1024 (原 512 太糊了)
    quality: 0.7,     // 0.7 足够清晰且体积小
    maxFileSize: 300 * 1024, // 300KB
};

/**
 * 预处理面部图像用于 AI 分析
 * 
 * 功能：
 * - 尺寸限制：最长边不超过 1024px，保持宽高比 (不裁切，防止丢失下巴/额头)
 * - JPEG 70% 质量压缩
 * - Base64 编码 (大小控制在 300KB 以内)
 * - EXIF 方向信息：现代浏览器 canvas.drawImage() 自动处理，无需单独旋转
 * - TODO: 重型图像处理建议迁移到 Web Worker，避免阻塞主线程
 */
export async function preprocessFaceImage(
    imageData: string,
    options: PreprocessOptions = {}
): Promise<PreprocessResult> {
    const opts = { ...DEFAULT_OPTIONS, ...options };

    return new Promise((resolve, reject) => {
        // 确保在浏览器环境
        if (typeof window === 'undefined') {
            reject(new Error("Image processing must run in browser environment"));
            return;
        }

        const img = new Image();

        img.onload = () => {
            try {
                const canvas = document.createElement("canvas");
                const ctx = canvas.getContext("2d", { willReadFrequently: true });

                if (!ctx) {
                    reject(new Error("Canvas context not available"));
                    return;
                }

                // 1. 计算目标尺寸 (保持宽高比)
                let width = img.width;
                let height = img.height;

                // 如果图片过大，按比例缩小
                if (width > opts.targetSize || height > opts.targetSize) {
                    const ratio = width / height;
                    if (width > height) {
                        // 宽图
                        width = opts.targetSize;
                        height = Math.round(width / ratio);
                    } else {
                        // 长图 (手机自拍常见)
                        height = opts.targetSize;
                        width = Math.round(height * ratio);
                    }
                }

                // 设置画布尺寸
                canvas.width = width;
                canvas.height = height;

                // 2. 绘制图像
                // 优化：启用平滑缩放
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = "high";
                ctx.drawImage(img, 0, 0, width, height);

                // 3. 智能压缩：使用 JPEG 保证兼容性，不尝试 WebP（避免部分浏览器/后端兼容问题）
                const mimeType = "image/jpeg";

                let processedImage = canvas.toDataURL(mimeType, opts.quality);
                let fileSize = getBase64Size(processedImage);

                // 如果超过最大大小，逐步降低质量
                let currentQuality = opts.quality;
                // 限制循环次数，防止死循环卡死 UI
                let attempts = 0;

                while (fileSize > opts.maxFileSize && currentQuality > 0.3 && attempts < 5) {
                    currentQuality -= 0.15; // 步进稍微大一点，快速收敛
                    processedImage = canvas.toDataURL(mimeType, currentQuality);
                    fileSize = getBase64Size(processedImage);
                    attempts++;
                }

                resolve({
                    imageData: processedImage,
                    originalSize: { width: img.width, height: img.height },
                    processedSize: { width, height },
                    fileSize,
                });
            } catch (error) {
                reject(new Error(`Image processing failed: ${error}`));
            }
        };

        img.onerror = () => {
            reject(new Error("Image loading failed"));
        };

        img.src = imageData;
    });
}

/**
 * 计算 Base64 字符串的实际字节大小
 */
function getBase64Size(base64: string): number {
    // 移除 data URL 前缀
    const base64Data = base64.split(",")[1] || base64;
    // Base64 编码比原始数据大约 33%
    return Math.ceil((base64Data.length * 3) / 4);
}
