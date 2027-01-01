package com.globallcloud.mobile;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.NotFoundException;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import java.util.Arrays;
import java.util.EnumMap;

/** Only the current luminance plane is examined. No camera data leaves the device. */
final class BarcodeReader {
    private final MultiFormatReader decoder=new MultiFormatReader();
    BarcodeReader() {
        EnumMap<DecodeHintType,Object> hints=new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.POSSIBLE_FORMATS,Arrays.asList(BarcodeFormat.CODE_128,BarcodeFormat.CODE_39,
            BarcodeFormat.CODE_93,BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,BarcodeFormat.UPC_A,
            BarcodeFormat.UPC_E,BarcodeFormat.ITF,BarcodeFormat.QR_CODE,BarcodeFormat.DATA_MATRIX,BarcodeFormat.PDF_417));
        decoder.setHints(hints);
    }
    String read(byte[] plane,int width,int height,int stride) {
        if (width<=0 || height<=0 || stride<width || (long)(height-1)*stride+width>plane.length) return null;
        String result=readPlane(plane,width,height,stride);
        if (result!=null) return result;
        // The long side of a 1-D label can be vertical in sensor coordinates.
        byte[] rotated=new byte[width*height];
        for (int y=0;y<height;y++)
            for (int x=0;x<width;x++) rotated[x*height+height-y-1]=plane[y*stride+x];
        return readPlane(rotated,height,width,height);
    }
    private String readPlane(byte[] plane,int width,int height,int stride) {
        try {
            PlanarYUVLuminanceSource pixels=new PlanarYUVLuminanceSource(plane,stride,height,0,0,width,height,false);
            return decoder.decodeWithState(new BinaryBitmap(new HybridBinarizer(pixels))).getText();
        } catch (NotFoundException missing) { return null; }
        finally { decoder.reset(); }
    }
}
