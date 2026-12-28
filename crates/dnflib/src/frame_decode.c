/* Avatar Studio compatibility for pixel data not covered by dnflib's DDS path.
 * Keep private atlas and palette types on the C side of the FFI boundary. */
#include "img.h"
#include "pixel.h"
#include <limits.h>
#include <stdlib.h>

static int is_placeholder(const ImgFile *img, const ImageFrame *f) {
    if (f->w != 1 || f->h != 1 || f->data_size != 0) return 0;
    if (img->version != IMG_VER2 && img->version != IMG_VER4 && img->version != IMG_VER5)
        return 0;
    if (f->mw > 0 && f->mh > 0)
        return f->x < 0 || f->y < 0 || f->x >= f->mw || f->y >= f->mh;
    return img->version != IMG_VER4 && f->format == DNF_FMT_ARGB_1555 &&
           f->mw == 0 && f->mh == 0 && f->x == 0 && f->y == 0;
}

static DnfError unpack_pixels(const uint8_t *data, size_t len, size_t expected,
                              size_t limit, uint8_t **raw, size_t *raw_len) {
    if (expected > limit) return DNF_ERR_LIMIT_EXCEEDED;
    /* Rotated zlib may start with 8C/CC, and a valid Oodle stream may contain
     * a false zlib header. Bound the probe to pixels plus rotation scratch. */
    size_t probe = len <= (limit - expected) / 2 ? expected + 2 * len : limit;
    DnfError e = dnf_zlib_decompress_limited(data, len, probe, raw, raw_len);
    if (e == DNF_OK && *raw_len != expected) {
        free(*raw);
        *raw = NULL;
        *raw_len = 0;
        e = DNF_ERR_DECOMPRESS;
    }
    if ((e == DNF_ERR_DECOMPRESS || e == DNF_ERR_LIMIT_EXCEEDED) &&
        dnf_is_oodle_payload(data, len))
        return dnf_texture_decompress_limited(data, len, expected, limit, raw, raw_len);
    return e;
}

/* Some V5 sprites store ARGB pixels instead of a DDS file. Populate the
 * library's single-atlas cache so its normal crop logic handles both kinds. */
static DnfError prepare_sprite(ImgPriv *priv, int index, size_t limit) {
    const SpriteFrameExt *ext = &priv->sprite_exts[index];
    int sprite = ext->sprite_index;
    if (sprite < 0 || sprite >= priv->sprite_count) return DNF_ERR_INVALID_INDEX;
    ImgSprite *sp = &priv->sprites[sprite];
    if (sp->format == DNF_FMT_BC7 && ext->rotate != 0) return DNF_ERR_UNSUPPORTED_VERSION;
    int stride = pixel_size(sp->format);
    if (!stride) return DNF_OK;
    if (priv->decoded_sprite_index != sprite) {
        img_clear_decoded_sprite(priv);
        priv->decoded_sprite_index = sprite;
    }
    if (priv->decoded_sprite_rgba) return DNF_OK;
    if (sp->w <= 0 || sp->h <= 0 || sp->w > (INT_MAX / 4) / sp->h ||
        !sp->zip_data || sp->data_size <= 0) return DNF_ERR_INVALID_FORMAT;
    size_t pixels = (size_t)sp->w * sp->h;
    if (pixels > limit / (4 + stride)) return DNF_ERR_LIMIT_EXCEEDED;
    if (!sp->raw_data) {
        DnfError e = unpack_pixels(sp->zip_data, sp->data_size, pixels * stride,
                                   limit, &sp->raw_data, &sp->raw_len);
        if (e) return e;
    }
    uint8_t *rgba = (uint8_t *)malloc(pixels * 4);
    if (!rgba) return DNF_ERR_OOM;
    DnfError e = pixel_to_rgba(sp->raw_data, sp->w, sp->h, sp->format, rgba);
    if (e) { free(rgba); return e; }
    priv->decoded_sprite_rgba = rgba;
    priv->decoded_sprite_len = pixels * 4;
    priv->decoded_sprite_w = sp->w;
    priv->decoded_sprite_h = sp->h;
    return DNF_OK;
}

/* Rust resolves LINK chains before calling this function. */
DnfError workbench_decode_frame(ImgFile *img, int index, size_t limit,
                                uint8_t **rgba, int *width, int *height) {
    if (!img || index < 0 || index >= img->frame_count) return DNF_ERR_INVALID_INDEX;
    ImgPriv *priv = (ImgPriv *)img->_priv;
    const ImageFrame *f = &img->frames[index];
    if (f->w <= 0 || f->h <= 0 || f->w > (INT_MAX / 4) / f->h)
        return DNF_ERR_INVALID_FORMAT;
    size_t count = (size_t)f->w * f->h;
    if (count > limit / 4) return DNF_ERR_LIMIT_EXCEEDED;
    if (f->compress == DNF_COMPRESS_DDS_ZLIB && priv && priv->sprite_exts && priv->sprites) {
        DnfError e = prepare_sprite(priv, index, limit - count * 4);
        if (e) return e;
    }
    int stride = pixel_size(f->format);
    if (f->compress != DNF_COMPRESS_ZLIB || !stride)
        return dnf_image_decode_limited(img, index, limit, rgba, width, height);
    if (is_placeholder(img, f)) {
        *width = *height = 1;
        *rgba = (uint8_t *)calloc(1, 4);
        return *rgba ? DNF_OK : DNF_ERR_OOM;
    }
    int indexed = f->format == DNF_FMT_ARGB_1555 && priv && priv->palette_count > 0;
    int empty_v5 = indexed && img->version == IMG_VER5 && priv->palettes[0].count == 0;
    if (!f->data || f->data_size <= 0 ||
        (!empty_v5 && !dnf_is_oodle_payload(f->data, f->data_size)))
        return dnf_image_decode_limited(img, index, limit, rgba, width, height);

    /* Oodle uses one byte per palette index but two or four per direct pixel. */
    img_clear_decoded_sprite(priv);
    indexed = indexed && !empty_v5;
    uint8_t *raw = NULL;
    size_t raw_len = 0;
    DnfError e = unpack_pixels(f->data, f->data_size, count * (indexed ? 1 : stride),
                               limit - count * 4, &raw, &raw_len);
    if (e) return e;
    uint8_t *pixels = (uint8_t *)malloc(count * 4);
    if (!pixels) { free(raw); return DNF_ERR_OOM; }
    e = indexed ? palette_decode(&priv->palettes[0], raw, (int)count, pixels)
                : pixel_to_rgba(raw, f->w, f->h, f->format, pixels);
    free(raw);
    if (e) { free(pixels); return e; }
    *rgba = pixels;
    *width = f->w;
    *height = f->h;
    return DNF_OK;
}
