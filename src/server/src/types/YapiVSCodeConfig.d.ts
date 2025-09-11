/** Yapi2Code配置文件类型 */
type YapiVSCodeConfig = {
    /** 补全返回类型 */
    responseType?: 'methodGeneric' | '';
    /** 
     * @param outerFunction: 放置的位置是外层的 Promise<T> 
     * @param fetchMethodGeneric: 作为请求方法的泛型 post<T>
     * @param null: 不进行校验 
    */
    responseTypePosition?: 'outerFunction' | 'fetchMethodGeneric' | 'null'
  }